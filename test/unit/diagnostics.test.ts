/**
 * Unit tests for runtime diagnostics: guarded callbacks, operation timing, event-loop stall
 * detection, the report text, and the Compare watcher's watch specs.
 */
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { watchSpecs } from '../../src/compare/watchSpecs';
import { guard } from '../../src/diagnostics/guard';
import type { DiagnosticsLog } from '../../src/diagnostics/logger';
import { formatReport, toMemoryMb, type DiagnosticsReport } from '../../src/diagnostics/report';
import { StallMonitor } from '../../src/diagnostics/stallMonitor';
import { OperationTimer } from '../../src/diagnostics/timing';
import { computeWalkRoots, mergeWalkRoots } from '../../src/fileset/match';

/** A logger that records every line by level. */
class RecordingLog implements DiagnosticsLog {
  readonly lines: { level: 'trace' | 'warn' | 'error'; message: string }[] = [];

  /** @param message Text to record. */
  trace(message: string): void {
    this.lines.push({ level: 'trace', message });
  }

  /** @param message Text to record. */
  warn(message: string): void {
    this.lines.push({ level: 'warn', message });
  }

  /** @param message Text to record. */
  error(message: string): void {
    this.lines.push({ level: 'error', message });
  }

  /**
   * Returns the messages logged at a level.
   * @param level Level to select.
   */
  at(level: 'trace' | 'warn' | 'error'): string[] {
    return this.lines.filter((line) => line.level === level).map((line) => line.message);
  }
}

/**
 * Returns a clock that advances only when told to.
 */
function manualClock(): { now: () => number; advance: (ms: number) => void } {
  let time = 0;
  return { now: () => time, advance: (ms) => (time += ms) };
}

/**
 * Blocks the event loop for a number of milliseconds.
 * @param ms Duration.
 */
function busyWait(ms: number): void {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Spin to hold the event loop.
  }
}

describe('guard', () => {
  it('logs and swallows a synchronous throw with the operation label', () => {
    const log = new RecordingLog();
    const wrapped = guard(log, 'test.sync', () => {
      throw new Error('boom');
    });
    expect(() => wrapped()).not.toThrow();
    expect(log.at('error')).toHaveLength(1);
    expect(log.at('error')[0]).toMatch(/^test\.sync failed: Error: boom/);
  });

  it('logs a rejected promise', async () => {
    const log = new RecordingLog();
    guard(log, 'test.async', async () => {
      throw new Error('later');
    })();
    await new Promise((resolve) => setImmediate(resolve));
    expect(log.at('error')[0]).toMatch(/^test\.async failed: Error: later/);
  });

  it('passes arguments through and logs nothing on success', () => {
    const log = new RecordingLog();
    const seen: number[] = [];
    guard(log, 'test.args', (a: number, b: number) => seen.push(a, b))(1, 2);
    expect(seen).toEqual([1, 2]);
    expect(log.lines).toEqual([]);
  });
});

describe('OperationTimer', () => {
  it('records synchronous durations at trace level and returns the result', () => {
    const log = new RecordingLog();
    const clock = manualClock();
    const timer = new OperationTimer(log, { now: clock.now });
    const result = timer.measure('op.sync', () => {
      clock.advance(12);
      return 'done';
    });
    expect(result).toBe('done');
    expect(timer.recent()).toEqual([{ label: 'op.sync', startedAt: 0, endedAt: 12, durationMs: 12, failed: false }]);
    expect(log.at('trace')).toEqual(['op.sync took 12.0 ms']);
  });

  it('warns about slow operations whatever the level', async () => {
    const log = new RecordingLog();
    const clock = manualClock();
    const timer = new OperationTimer(log, { now: clock.now, slowMs: 100 });
    await timer.measure('op.slow', async () => {
      clock.advance(150);
    });
    expect(log.at('warn')).toEqual(['Slow operation: op.slow took 150.0 ms']);
    expect(timer.slowest()?.label).toBe('op.slow');
  });

  it('records failures and rethrows them', async () => {
    const log = new RecordingLog();
    const timer = new OperationTimer(log, { now: manualClock().now });
    expect(() => timer.measure('op.throw', () => {
      throw new Error('sync');
    })).toThrow('sync');
    await expect(timer.measure('op.reject', () => Promise.reject(new Error('async')))).rejects.toThrow('async');
    expect(timer.recent().map((t) => [t.label, t.failed])).toEqual([['op.throw', true], ['op.reject', true]]);
  });

  it('tracks running operations and keeps a bounded history', async () => {
    const log = new RecordingLog();
    const clock = manualClock();
    const timer = new OperationTimer(log, { now: clock.now, historySize: 3 });
    let release!: () => void;
    const pending = timer.measure('op.pending', () => new Promise<void>((resolve) => (release = resolve)));
    expect(timer.activeLabels()).toEqual(['op.pending']);
    for (let i = 0; i < 5; i++) {
      clock.advance(1);
      timer.measure(`op.${i}`, () => undefined);
    }
    expect(timer.recent().map((t) => t.label)).toEqual(['op.2', 'op.3', 'op.4']);
    expect(timer.labelsSince(4)).toEqual(['op.pending', 'op.3', 'op.4']);
    release();
    await pending;
    expect(timer.activeLabels()).toEqual([]);
  });
});

describe('StallMonitor', () => {
  let monitor: StallMonitor | undefined;

  afterEach(() => {
    monitor?.dispose();
    monitor = undefined;
  });

  it('reports a blocked event loop and names the running operation', async () => {
    const log = new RecordingLog();
    const timer = new OperationTimer(log);
    monitor = new StallMonitor(log, timer, { thresholdMs: 150, intervalMs: 60_000 });
    monitor.setEnabled(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    timer.measure('op.busy', () => busyWait(400));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const stall = monitor.check();
    expect(stall).toBeDefined();
    expect(stall!.maxDelayMs).toBeGreaterThanOrEqual(150);
    expect(stall!.operations).toContain('op.busy');
    expect(monitor.count).toBe(1);
    expect(monitor.worst).toEqual(stall);
    expect(log.at('warn').some((line) => line.includes('op.busy'))).toBe(true);
  });

  it('reports nothing for a quiet loop and nothing while disabled', async () => {
    const log = new RecordingLog();
    monitor = new StallMonitor(log, new OperationTimer(log), { thresholdMs: 250, intervalMs: 60_000 });
    expect(monitor.check()).toBeUndefined();
    monitor.setEnabled(true);
    expect(monitor.enabled).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(monitor.check()).toBeUndefined();
    monitor.setEnabled(false);
    expect(monitor.enabled).toBe(false);
    expect(log.at('warn')).toEqual([]);
  });
});

describe('formatReport', () => {
  it('lists watchers, stalls, and recent operations', () => {
    const report: DiagnosticsReport = {
      generatedAt: '2026-01-01T00:00:00.000Z',
      extensionVersion: '0.1.0',
      ide: 'Cursor',
      ideVersion: '1.99.0',
      platform: 'win32 x64, Node 20.0.0',
      logLevel: 'Trace',
      registryPath: 'C:\\Users\\me\\AppData\\Roaming\\Async\\registry.json',
      repoCount: 2,
      workflowCount: 1,
      registryErrors: [],
      pairedWorkflows: 1,
      watched: [{ base: 'C:\\repos\\alpha\\.cursor', pattern: '**/*' }],
      fileEventsReceived: 7,
      compareRefreshes: 2,
      runningOperations: [],
      recentOperations: [{ label: 'registry.reload', startedAt: 0, endedAt: 3, durationMs: 3, failed: false }],
      slowestOperation: { label: 'registry.reload', startedAt: 0, endedAt: 3, durationMs: 3, failed: false },
      stallMonitorEnabled: true,
      stallCount: 1,
      worstStall: { detectedAt: Date.UTC(2026, 0, 1), maxDelayMs: 420, operations: [] },
      memoryMb: toMemoryMb({ rss: 104857600, heapUsed: 52428800, heapTotal: 62914560, external: 1048576, arrayBuffers: 0 })
    };
    const text = formatReport(report);
    expect(text).toContain('watching C:\\repos\\alpha\\.cursor (**/*)');
    expect(text).toContain('7 file event(s), 2 refresh(es)');
    expect(text).toContain('worst 420 ms at 2026-01-01T00:00:00.000Z during no Async operation');
    expect(text).toContain('Memory (MB): rss 100, heap 50/60, external 1');
    expect(text).toContain('    registry.reload: 3.0 ms');
  });
});

describe('watchSpecs', () => {
  const repo = path.resolve('/repos/alpha');

  it('watches folder roots and their parents, and single files non-recursively', () => {
    expect(watchSpecs(repo, computeWalkRoots(['.cursor/**', 'AGENTS.md']))).toEqual([
      { repoRoot: repo, base: repo, pattern: '.cursor' },
      { repoRoot: repo, base: path.join(repo, '.cursor'), pattern: '**/*' },
      { repoRoot: repo, base: repo, pattern: 'AGENTS.md' }
    ]);
  });

  it('watches the whole repo only for a root at the repo folder', () => {
    expect(watchSpecs(repo, computeWalkRoots(['**/*.mdc']))).toEqual([{ repoRoot: repo, base: repo, pattern: '**/*' }]);
  });

  it('merges the roots of several workflows', () => {
    const roots = mergeWalkRoots([...computeWalkRoots(['.cursor/rules/**']), ...computeWalkRoots(['.cursor/**'])]);
    expect(roots).toEqual([{ path: '.cursor', isFile: false }]);
  });
});

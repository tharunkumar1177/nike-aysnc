/**
 * Measures Async operations. Every duration is logged at trace level, slow operations are logged
 * as warnings at any level, and recent timings are kept for the diagnostics report and for
 * naming the operations that were running when the event loop stalled.
 */
import { isThenable } from './guard';
import type { DiagnosticsLog } from './logger';

/** Operations slower than this are logged as warnings. */
export const SLOW_OPERATION_MS = 1000;

/** Number of finished operations kept. */
export const TIMING_HISTORY_SIZE = 50;

/** One finished operation. */
export interface OperationTiming {
  readonly label: string;
  /** Clock reading when the operation started. */
  readonly startedAt: number;
  /** Clock reading when the operation finished. */
  readonly endedAt: number;
  readonly durationMs: number;
  readonly failed: boolean;
}

/** Options for an operation timer. */
export interface OperationTimerOptions {
  /** Millisecond clock; defaults to `performance.now`. */
  readonly now?: () => number;
  /** Threshold for slow-operation warnings. */
  readonly slowMs?: number;
  /** Number of finished operations kept. */
  readonly historySize?: number;
}

/** Times operations and remembers the most recent ones. */
export class OperationTimer {
  private readonly history: OperationTiming[] = [];
  private readonly running = new Map<number, { readonly label: string; readonly startedAt: number }>();
  private readonly now: () => number;
  private readonly slowMs: number;
  private readonly historySize: number;
  private nextId = 0;
  private slowestTiming: OperationTiming | undefined;

  /**
   * @param log Logger for durations and slow-operation warnings.
   * @param options Clock and thresholds.
   */
  constructor(
    private readonly log: DiagnosticsLog,
    options: OperationTimerOptions = {}
  ) {
    this.now = options.now ?? (() => performance.now());
    this.slowMs = options.slowMs ?? SLOW_OPERATION_MS;
    this.historySize = options.historySize ?? TIMING_HISTORY_SIZE;
  }

  /**
   * Runs `fn` and records how long it took. Works for synchronous and promise-returning functions;
   * the result or failure passes through unchanged.
   * @param label Operation name.
   * @param fn Operation to run.
   */
  measure<T>(label: string, fn: () => T): T {
    const id = this.nextId++;
    const startedAt = this.now();
    this.running.set(id, { label, startedAt });
    let result: T;
    try {
      result = fn();
    } catch (error) {
      this.finish(id, label, startedAt, true);
      throw error;
    }
    if (isThenable(result)) {
      result.then(
        () => this.finish(id, label, startedAt, false),
        () => this.finish(id, label, startedAt, true)
      );
    } else {
      this.finish(id, label, startedAt, false);
    }
    return result;
  }

  /** The most recent finished operations, oldest first. */
  recent(): readonly OperationTiming[] {
    return [...this.history];
  }

  /** The slowest operation finished in this session. */
  slowest(): OperationTiming | undefined {
    return this.slowestTiming;
  }

  /** Names of operations that are still running. */
  activeLabels(): string[] {
    return [...this.running.values()].map((op) => op.label);
  }

  /**
   * Names of operations that were running at any moment since a clock reading: those still
   * running plus those that finished after it.
   * @param since Clock reading.
   */
  labelsSince(since: number): string[] {
    const labels = new Set(this.activeLabels());
    for (const timing of this.history) {
      if (timing.endedAt >= since) {
        labels.add(timing.label);
      }
    }
    return [...labels];
  }

  /** Current clock reading, on the same clock as the recorded timings. */
  clock(): number {
    return this.now();
  }

  /**
   * Records a finished operation and logs its duration.
   * @param id Running-operation id.
   * @param label Operation name.
   * @param startedAt Clock reading at the start.
   * @param failed Whether the operation threw or rejected.
   */
  private finish(id: number, label: string, startedAt: number, failed: boolean): void {
    this.running.delete(id);
    const endedAt = this.now();
    const timing: OperationTiming = { label, startedAt, endedAt, durationMs: endedAt - startedAt, failed };
    this.history.push(timing);
    if (this.history.length > this.historySize) {
      this.history.shift();
    }
    if (!this.slowestTiming || timing.durationMs > this.slowestTiming.durationMs) {
      this.slowestTiming = timing;
    }
    const text = `${label} took ${timing.durationMs.toFixed(1)} ms${failed ? ' (failed)' : ''}`;
    if (timing.durationMs > this.slowMs) {
      this.log.warn(`Slow operation: ${text}`);
    } else {
      this.log.trace(text);
    }
  }
}

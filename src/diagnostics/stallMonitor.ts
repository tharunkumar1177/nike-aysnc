/**
 * Detects event-loop stalls in the extension host while verbose logging is on. Each check reads
 * the worst delay since the previous check and, when it passes the threshold, logs a warning that
 * names the Async operations running in that window, or says none were.
 */
import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';
import type { DiagnosticsLog } from './logger';
import type { OperationTimer } from './timing';

/** Delays at or above this are reported as stalls. */
export const STALL_THRESHOLD_MS = 250;

/** Time between checks. */
export const STALL_CHECK_INTERVAL_MS = 5000;

/** Sampling resolution of the delay histogram. */
const HISTOGRAM_RESOLUTION_MS = 20;

/** One detected stall. */
export interface StallRecord {
  /** Wall-clock time of the check that found it, in epoch milliseconds. */
  readonly detectedAt: number;
  /** Worst event-loop delay in the window. */
  readonly maxDelayMs: number;
  /** Async operations that were running during the window. */
  readonly operations: readonly string[];
}

/** Options for a stall monitor. */
export interface StallMonitorOptions {
  readonly thresholdMs?: number;
  readonly intervalMs?: number;
}

/** Samples event-loop delay while enabled. */
export class StallMonitor {
  private histogram: IntervalHistogram | undefined;
  private interval: NodeJS.Timeout | undefined;
  private windowStart = 0;
  private worstStall: StallRecord | undefined;
  private stallCount = 0;
  private readonly thresholdMs: number;
  private readonly intervalMs: number;

  /**
   * @param log Logger for stall warnings.
   * @param timer Operation timer used to name the operations in a stalled window.
   * @param options Threshold and check interval.
   */
  constructor(
    private readonly log: DiagnosticsLog,
    private readonly timer: OperationTimer,
    options: StallMonitorOptions = {}
  ) {
    this.thresholdMs = options.thresholdMs ?? STALL_THRESHOLD_MS;
    this.intervalMs = options.intervalMs ?? STALL_CHECK_INTERVAL_MS;
  }

  /** Whether the monitor is sampling. */
  get enabled(): boolean {
    return this.histogram !== undefined;
  }

  /** The worst stall seen in this session. */
  get worst(): StallRecord | undefined {
    return this.worstStall;
  }

  /** Number of stalls seen in this session. */
  get count(): number {
    return this.stallCount;
  }

  /**
   * Starts or stops sampling.
   * @param enabled Whether to sample.
   */
  setEnabled(enabled: boolean): void {
    if (enabled && !this.histogram) {
      this.histogram = monitorEventLoopDelay({ resolution: HISTOGRAM_RESOLUTION_MS });
      this.histogram.enable();
      this.windowStart = this.timer.clock();
      this.interval = setInterval(() => this.check(), this.intervalMs);
      this.interval.unref();
    } else if (!enabled && this.histogram) {
      this.stop();
    }
  }

  /**
   * Reads and resets the delay histogram, and records a stall when the worst delay passed the
   * threshold.
   * @returns The stall found, if any.
   */
  check(): StallRecord | undefined {
    if (!this.histogram) {
      return undefined;
    }
    const maxDelayMs = this.histogram.max / 1e6;
    const since = this.windowStart;
    this.histogram.reset();
    this.windowStart = this.timer.clock();
    if (!Number.isFinite(maxDelayMs) || maxDelayMs < this.thresholdMs) {
      return undefined;
    }
    const stall: StallRecord = { detectedAt: Date.now(), maxDelayMs, operations: this.timer.labelsSince(since) };
    this.stallCount++;
    if (!this.worstStall || stall.maxDelayMs > this.worstStall.maxDelayMs) {
      this.worstStall = stall;
    }
    const cause = stall.operations.length > 0
      ? `Async operations running: ${stall.operations.join(', ')}`
      : 'no Async operation was running';
    this.log.warn(`Extension host event loop blocked for ${maxDelayMs.toFixed(0)} ms; ${cause}.`);
    return stall;
  }

  /**
   * Stops sampling.
   */
  dispose(): void {
    this.stop();
  }

  /**
   * Disables the histogram and clears the check interval.
   */
  private stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }
    this.histogram?.disable();
    this.histogram = undefined;
  }
}

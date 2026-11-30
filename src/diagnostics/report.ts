/**
 * The diagnostics report: a snapshot of Async's runtime state that a user attaches when reporting
 * a slow or frozen IDE, and its plain-text form for the Async log.
 */
import type { StallRecord } from './stallMonitor';
import type { OperationTiming } from './timing';

/** A watched folder and glob. */
export interface WatchedEntry {
  readonly base: string;
  readonly pattern: string;
}

/** Runtime state of Async at one moment. */
export interface DiagnosticsReport {
  readonly generatedAt: string;
  readonly extensionVersion: string;
  readonly ide: string;
  readonly ideVersion: string;
  readonly platform: string;
  readonly logLevel: string;
  readonly registryPath: string;
  readonly repoCount: number;
  readonly workflowCount: number;
  readonly registryErrors: readonly string[];
  readonly pairedWorkflows: number;
  readonly watched: readonly WatchedEntry[];
  readonly fileEventsReceived: number;
  readonly compareRefreshes: number;
  readonly runningOperations: readonly string[];
  readonly recentOperations: readonly OperationTiming[];
  readonly slowestOperation: OperationTiming | undefined;
  readonly stallMonitorEnabled: boolean;
  readonly stallCount: number;
  readonly worstStall: StallRecord | undefined;
  /** Extension host memory in megabytes. */
  readonly memoryMb: { readonly rss: number; readonly heapUsed: number; readonly heapTotal: number; readonly external: number };
}

/**
 * Converts `process.memoryUsage()` output to megabytes with one decimal.
 * @param usage Memory usage in bytes.
 */
export function toMemoryMb(usage: NodeJS.MemoryUsage): DiagnosticsReport['memoryMb'] {
  const mb = (bytes: number): number => Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return { rss: mb(usage.rss), heapUsed: mb(usage.heapUsed), heapTotal: mb(usage.heapTotal), external: mb(usage.external) };
}

/**
 * Formats a report as indented plain text.
 * @param report Report to format.
 */
export function formatReport(report: DiagnosticsReport): string {
  const timing = (t: OperationTiming): string => `${t.label}: ${t.durationMs.toFixed(1)} ms${t.failed ? ' (failed)' : ''}`;
  const lines = [
    `Async diagnostics (${report.generatedAt})`,
    `  Async ${report.extensionVersion} on ${report.ide} ${report.ideVersion} (${report.platform}), log level ${report.logLevel}`,
    `  Registry: ${report.registryPath}`,
    `    ${report.repoCount} repo(s), ${report.workflowCount} workflow(s), ${report.registryErrors.length} problem(s)`,
    ...report.registryErrors.map((error) => `    problem: ${error}`),
    `  Compare: ${report.pairedWorkflows} paired workflow(s), ${report.watched.length} watcher(s), ` +
      `${report.fileEventsReceived} file event(s), ${report.compareRefreshes} refresh(es)`,
    ...report.watched.map((watch) => `    watching ${watch.base} (${watch.pattern})`),
    `  Running operations: ${report.runningOperations.length > 0 ? report.runningOperations.join(', ') : 'none'}`,
    `  Slowest operation: ${report.slowestOperation ? timing(report.slowestOperation) : 'none yet'}`,
    `  Stall monitor: ${report.stallMonitorEnabled ? 'on' : 'off (set the Async log level to Trace or Debug to turn it on)'}`,
    `    ${report.stallCount} stall(s)` +
      (report.worstStall
        ? `; worst ${report.worstStall.maxDelayMs.toFixed(0)} ms at ${new Date(report.worstStall.detectedAt).toISOString()} ` +
          `during ${report.worstStall.operations.length > 0 ? report.worstStall.operations.join(', ') : 'no Async operation'}`
        : ''),
    `  Memory (MB): rss ${report.memoryMb.rss}, heap ${report.memoryMb.heapUsed}/${report.memoryMb.heapTotal}, external ${report.memoryMb.external}`,
    `  Recent operations (${report.recentOperations.length}, oldest first):`,
    ...report.recentOperations.map((t) => `    ${timing(t)}`)
  ];
  return lines.join('\n');
}

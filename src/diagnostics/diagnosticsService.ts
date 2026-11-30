/**
 * Editor-side diagnostics: turns the stall monitor on and off with the Async log level, collects
 * the diagnostics report, and registers the "Async: Show Diagnostics" command.
 */
import * as vscode from 'vscode';
import type { CompareModel } from '../compare/compareModel';
import type { CompareWatcher } from '../compare/compareWatcher';
import { COMMANDS } from '../constants';
import type { RegistryService } from '../registry/registryService';
import { registerSafeCommand } from '../ui/command';
import { formatReport, toMemoryMb, type DiagnosticsReport } from './report';
import { StallMonitor } from './stallMonitor';
import type { OperationTimer } from './timing';

/** Owns the stall monitor and the diagnostics command. */
export class DiagnosticsService implements vscode.Disposable {
  private readonly stalls: StallMonitor;
  private readonly disposables: vscode.Disposable[];

  /**
   * @param context Extension context, for the version and the log folder.
   * @param log Async log channel.
   * @param timer Operation timer shared by every component.
   * @param registry Registry state.
   * @param compareModel Compare session state.
   * @param watcher Compare watcher.
   */
  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly log: vscode.LogOutputChannel,
    private readonly timer: OperationTimer,
    private readonly registry: RegistryService,
    private readonly compareModel: CompareModel,
    private readonly watcher: CompareWatcher
  ) {
    this.stalls = new StallMonitor(log, timer);
    this.applyLogLevel(log.logLevel);
    this.disposables = [
      this.stalls,
      log.onDidChangeLogLevel((level) => this.applyLogLevel(level)),
      registerSafeCommand(COMMANDS.showDiagnostics, log, () => this.show())
    ];
  }

  /**
   * Collects the current diagnostics report.
   */
  collect(): DiagnosticsReport {
    const registry = this.registry.registry;
    const watcherStats = this.watcher.stats;
    return {
      generatedAt: new Date().toISOString(),
      extensionVersion: String(this.context.extension.packageJSON.version ?? 'unknown'),
      ide: vscode.env.appName,
      ideVersion: vscode.version,
      platform: `${process.platform} ${process.arch}, Node ${process.versions.node}`,
      logLevel: vscode.LogLevel[this.log.logLevel] ?? String(this.log.logLevel),
      registryPath: this.registry.filePath,
      repoCount: registry?.repos.length ?? 0,
      workflowCount: registry?.workflows.length ?? 0,
      registryErrors: this.registry.errors,
      pairedWorkflows: this.compareModel.pairedWorkflows().length,
      watched: watcherStats.watched.map((spec) => ({ base: spec.base, pattern: spec.pattern })),
      fileEventsReceived: watcherStats.eventsReceived,
      compareRefreshes: watcherStats.refreshes,
      runningOperations: this.timer.activeLabels(),
      recentOperations: this.timer.recent(),
      slowestOperation: this.timer.slowest(),
      stallMonitorEnabled: this.stalls.enabled,
      stallCount: this.stalls.count,
      worstStall: this.stalls.worst,
      memoryMb: toMemoryMb(process.memoryUsage())
    };
  }

  /**
   * Releases the stall monitor, the listener, and the command.
   */
  dispose(): void {
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /**
   * Writes the report to the Async log, shows the log, and offers to open the log folder.
   * @returns The report, for programmatic callers.
   */
  private show(): DiagnosticsReport {
    const report = this.collect();
    this.log.info(formatReport(report));
    this.log.show(true);
    void vscode.window
      .showInformationMessage('Async: diagnostics written to the Async log.', 'Open Log Folder')
      .then((choice) => {
        if (choice === 'Open Log Folder') {
          void vscode.env.openExternal(this.context.logUri);
        }
      });
    return report;
  }

  /**
   * Runs the stall monitor only at the Trace and Debug levels.
   * @param level Current Async log level.
   */
  private applyLogLevel(level: vscode.LogLevel): void {
    this.stalls.setEnabled(level === vscode.LogLevel.Trace || level === vscode.LogLevel.Debug);
  }
}

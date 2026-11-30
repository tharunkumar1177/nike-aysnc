/**
 * The value `activate` returns. Integration tests and other extensions use it to read state that
 * the tree views otherwise only display.
 */
import type { FileNode } from './compare/compareTree';
import type { DiagnosticsReport } from './diagnostics/report';
import type { MigrationPlan } from './migrate/planner';

/** Read access to Async state. */
export interface AsyncHarnessApi {
  /** Absolute path of the registry file this session uses. */
  readonly registryPath: string;
  /**
   * Reloads the registry from disk immediately instead of waiting for the file watcher.
   */
  reloadRegistry(): Promise<void>;
  /**
   * Returns the Compare view's file items for a workflow's selected pair.
   * @param workflowId Workflow id.
   */
  getCompareEntries(workflowId: string): Promise<readonly FileNode[]>;
  /**
   * Returns the migration plan the Migration view shows, if any.
   */
  getMigrationPlan(): MigrationPlan | undefined;
  /**
   * Returns the diagnostics report that "Async: Show Diagnostics" writes, without logging it.
   */
  getDiagnostics(): DiagnosticsReport;
}

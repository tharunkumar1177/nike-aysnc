/**
 * Identifiers that package.json contributes and the extension registers. Every id uses the
 * `async-harness` prefix because "Async" alone is too common a term to be unique.
 */

/** Command ids contributed in package.json. */
export const COMMANDS = {
  openRegistry: 'async-harness.openRegistry',
  addRepo: 'async-harness.addRepo',
  addWorkflow: 'async-harness.addWorkflow',
  compareRefresh: 'async-harness.compare.refresh',
  compareSelectPair: 'async-harness.compare.selectPair',
  compareSwapSides: 'async-harness.compare.swapSides',
  compareOpenDiff: 'async-harness.compare.openDiff',
  compareCopyToRight: 'async-harness.compare.copyToRight',
  compareCopyToLeft: 'async-harness.compare.copyToLeft',
  compareDeleteLeft: 'async-harness.compare.deleteLeft',
  compareDeleteRight: 'async-harness.compare.deleteRight',
  migratePlan: 'async-harness.migrate.plan',
  migrateApply: 'async-harness.migrate.apply',
  migrateClear: 'async-harness.migrate.clear',
  migrateOpenChange: 'async-harness.migrate.openChange',
  showDiagnostics: 'async-harness.diagnostics.show'
} as const;

/** Tree view ids contributed in package.json. */
export const VIEWS = {
  compare: 'async-harness.compare',
  migrate: 'async-harness.migrate'
} as const;

/** URI scheme of the read-only empty document shown when a file exists on only one side. */
export const EMPTY_DOCUMENT_SCHEME = 'async-harness-empty';

/** Name of the output channel that records registry problems, migration summaries, and diagnostics. */
export const OUTPUT_CHANNEL_NAME = 'Async';

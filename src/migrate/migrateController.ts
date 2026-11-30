/**
 * Migration commands and view: preview a workflow's migration, tick changes, open their diffs,
 * and apply them with a git warning, hash-guarded writes, and a summary.
 */
import * as vscode from 'vscode';
import { openFileDiff } from '../compare/diff';
import { COMMANDS, VIEWS } from '../constants';
import { guard } from '../diagnostics/guard';
import type { OperationTimer } from '../diagnostics/timing';
import { createFileSetMatcher } from '../fileset/match';
import type { RegistryService } from '../registry/registryService';
import { registerSafeCommand, shouldConfirm } from '../ui/command';
import { resolveWorkflow } from '../ui/pickers';
import { applyChanges, type ApplyOutcome } from './apply';
import { checkUncommitted, type GitCheck } from './gitStatus';
import { ChangeNode, MigrationTreeProvider, type MigrationNode } from './migrateTree';
import { buildMigrationPlan, type MigrationPlan, type TargetPlan } from './planner';

/** Result of applying a migration to one target. */
export interface TargetSummary {
  readonly repoId: string;
  readonly label: string;
  readonly outcome: ApplyOutcome;
}

/** Result of applying a migration. */
export interface MigrationSummary {
  readonly workflowId: string;
  readonly masterId: string;
  readonly targets: readonly TargetSummary[];
}

/** Owns the Migration view and its commands. */
export class MigrationController implements vscode.Disposable {
  private readonly tree = new MigrationTreeProvider();
  private readonly view: vscode.TreeView<MigrationNode>;
  private readonly disposables: vscode.Disposable[];

  /**
   * @param registry Registry state.
   * @param log Output channel for summaries.
   * @param timer Operation timer for planning, git checks, and applying.
   */
  constructor(
    private readonly registry: RegistryService,
    private readonly log: vscode.LogOutputChannel,
    private readonly timer: OperationTimer
  ) {
    this.view = vscode.window.createTreeView(VIEWS.migrate, { treeDataProvider: this.tree, showCollapseAll: true });
    this.disposables = [
      this.tree,
      this.view,
      this.view.onDidChangeCheckboxState(guard(log, 'migrate.checkboxes', (event) => this.handleCheckboxes(event))),
      registry.onDidChange(guard(log, 'migrate.registryChange', () => this.handleRegistryChange())),
      registerSafeCommand(COMMANDS.migratePlan, log, (arg?: unknown) => this.plan(arg)),
      registerSafeCommand(COMMANDS.migrateApply, log, (options?: unknown) => this.apply(options)),
      registerSafeCommand(COMMANDS.migrateClear, log, () => this.clear()),
      registerSafeCommand(COMMANDS.migrateOpenChange, log, (node?: unknown) => this.openChange(node))
    ];
  }

  /** The plan currently previewed, if any. */
  get currentPlan(): MigrationPlan | undefined {
    return this.tree.currentPlan;
  }

  /**
   * Builds and shows the migration preview for a workflow.
   * @param arg Workflow item, workflow id, or undefined to pick one.
   */
  async plan(arg: unknown): Promise<MigrationPlan | undefined> {
    const workflow = await resolveWorkflow(this.registry, arg, 'Async: preview migration');
    if (!workflow) {
      return undefined;
    }
    const plan = await vscode.window.withProgress(
      { location: { viewId: VIEWS.migrate }, title: 'Planning migration' },
      () => this.timer.measure(`migrate.plan ${workflow.id}`, () =>
        buildMigrationPlan(workflow, this.registry.membersOf(workflow), undefined, this.timer)
      )
    );
    this.tree.setPlan(plan);
    this.view.message = `${workflow.label}: from ${plan.master.label} to ${plan.targets.length} repo(s)`;
    void vscode.commands.executeCommand(`${VIEWS.migrate}.focus`);
    return plan;
  }

  /**
   * Applies every ticked change of the current plan, then rebuilds the preview.
   * @param options Programmatic options; `{ confirm: false }` skips the uncommitted-changes warning.
   */
  async apply(options: unknown): Promise<MigrationSummary | undefined> {
    const plan = this.tree.currentPlan;
    if (!plan) {
      throw new Error('Preview a migration first.');
    }
    const targets = plan.targets.filter((target) => target.changes.some((change) => change.selected));
    if (targets.length === 0) {
      void vscode.window.showInformationMessage('Async: no changes are ticked.');
      return undefined;
    }
    if (shouldConfirm(options) && !(await this.confirmGitRisk(plan, targets))) {
      return undefined;
    }

    const results: TargetSummary[] = [];
    for (const target of targets) {
      const outcome = await this.timer.measure(`migrate.apply ${target.repo.id}`, () =>
        applyChanges(plan.master.path, target.repo.path, target.changes)
      );
      results.push({ repoId: target.repo.id, label: target.repo.label, outcome });
    }
    const summary: MigrationSummary = { workflowId: plan.workflow.id, masterId: plan.master.id, targets: results };
    this.report(plan, summary);

    if (this.registry.findWorkflow(plan.workflow.id)) {
      await this.plan(plan.workflow.id);
    } else {
      this.clear();
    }
    return summary;
  }

  /**
   * Releases the view, the commands, and listeners.
   */
  dispose(): void {
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /**
   * Clears the preview.
   */
  private clear(): void {
    this.tree.setPlan(undefined);
    this.view.message = undefined;
  }

  /**
   * Opens the diff of a planned change: the target's current file on the left, the master's on the right.
   * @param node Change item.
   */
  private async openChange(node: unknown): Promise<void> {
    if (!(node instanceof ChangeNode)) {
      throw new Error('Run this command on a change in the Async Migration view.');
    }
    const { plan, target, change } = node;
    await openFileDiff(
      change.relPath,
      { root: target.repo.path, label: target.repo.label, exists: change.kind !== 'create' },
      { root: plan.master.path, label: plan.master.label, exists: change.kind !== 'delete' },
      '<-'
    );
  }

  /**
   * Re-checks git status for the targets about to change and asks before touching any target
   * whose workflow files git cannot fully restore.
   * @param plan Current plan.
   * @param targets Targets with ticked changes.
   * @returns Whether to continue.
   */
  private async confirmGitRisk(plan: MigrationPlan, targets: readonly TargetPlan[]): Promise<boolean> {
    const matcher = createFileSetMatcher(plan.workflow.include, plan.workflow.exclude);
    const checks = await Promise.all(
      targets.map((target) => this.timer.measure(`git.status ${target.repo.id}`, () => checkUncommitted(target.repo.path, matcher)))
    );
    const risks = targets
      .map((target, index) => describeGitRisk(target, checks[index]))
      .filter((line): line is string => line !== undefined);
    if (risks.length === 0) {
      return true;
    }
    const choice = await vscode.window.showWarningMessage(
      'Some targets have changes that git cannot undo. Apply the migration anyway?',
      { modal: true, detail: risks.join('\n') },
      'Apply Anyway'
    );
    return choice === 'Apply Anyway';
  }

  /**
   * Writes the summary to the output channel and shows a notification.
   * @param plan Applied plan.
   * @param summary Apply results.
   */
  private report(plan: MigrationPlan, summary: MigrationSummary): void {
    const lines = [`Migration of "${plan.workflow.label}" from ${plan.master.label}:`];
    const totals = { written: 0, deleted: 0, skipped: 0, failed: 0 };
    for (const { label, outcome } of summary.targets) {
      totals.written += outcome.written.length;
      totals.deleted += outcome.deleted.length;
      totals.skipped += outcome.skipped.length;
      totals.failed += outcome.failed.length;
      lines.push(
        `  ${label}: ${outcome.written.length} written, ${outcome.deleted.length} deleted, ` +
          `${outcome.skipped.length} skipped, ${outcome.failed.length} failed`,
        ...outcome.written.map((p) => `    written ${p}`),
        ...outcome.deleted.map((p) => `    deleted ${p}`),
        ...outcome.skipped.map((s) => `    skipped ${s.relPath}: ${s.reason}`),
        ...outcome.failed.map((f) => `    failed ${f.relPath}: ${f.error}`)
      );
    }
    this.log.info(lines.join('\n'));

    const message =
      `Async: migration finished. ${totals.written} written, ${totals.deleted} deleted, ` +
      `${totals.skipped} skipped, ${totals.failed} failed.`;
    const shown = totals.skipped + totals.failed > 0
      ? vscode.window.showWarningMessage(message, 'Show Details')
      : vscode.window.showInformationMessage(message, 'Show Details');
    void shown.then((choice) => {
      if (choice === 'Show Details') {
        this.log.show(true);
      }
    });
  }

  /**
   * Stores ticked state from checkbox clicks and refreshes the target counts.
   * @param event Checkbox change event.
   */
  private handleCheckboxes(event: vscode.TreeCheckboxChangeEvent<MigrationNode>): void {
    for (const [node, state] of event.items) {
      if (node instanceof ChangeNode) {
        node.change.selected = state === vscode.TreeItemCheckboxState.Checked;
      }
    }
    this.tree.refresh();
  }

  /**
   * Clears the preview when the registry no longer defines its workflow the same way.
   */
  private handleRegistryChange(): void {
    const plan = this.tree.currentPlan;
    if (!plan) {
      return;
    }
    const workflow = this.registry.findWorkflow(plan.workflow.id);
    if (!workflow || JSON.stringify(workflow) !== JSON.stringify(plan.workflow)) {
      this.clear();
      this.view.message = 'The workflow changed in the registry. Preview the migration again.';
    }
  }
}

/**
 * Describes why git cannot fully undo a migration into a target, or returns undefined when it can.
 * @param target Target plan.
 * @param check Fresh git check.
 */
function describeGitRisk(target: TargetPlan, check: GitCheck): string | undefined {
  switch (check.kind) {
    case 'clean':
      return undefined;
    case 'dirty':
      return `${target.repo.label}: ${check.paths.length} uncommitted file(s) in the workflow (${check.paths.slice(0, 5).join(', ')}${check.paths.length > 5 ? ', ...' : ''})`;
    case 'unavailable':
      return `${target.repo.label}: git status unavailable (${check.reason})`;
  }
}

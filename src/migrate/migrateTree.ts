/**
 * Tree items and data provider for the Migration view: one item per target repo and, under it, one
 * checkbox item per planned change.
 */
import * as vscode from 'vscode';
import { COMMANDS } from '../constants';
import type { ChangeKind, MigrationPlan, PlannedChange, TargetPlan } from './planner';

/** A target repo in the preview. */
export class TargetNode extends vscode.TreeItem {
  /**
   * @param target Target plan shown by this item.
   */
  constructor(readonly target: TargetPlan) {
    super(target.repo.label, vscode.TreeItemCollapsibleState.Expanded);
    this.id = `target:${target.repo.id}`;
    this.contextValue = 'asyncTarget';
    const selected = target.changes.filter((change) => change.selected).length;
    const parts = target.error
      ? ['cannot scan']
      : [target.changes.length === 0 ? 'up to date' : `${selected} of ${target.changes.length} changes ticked`];
    if (target.git.kind === 'dirty') {
      parts.push(`${target.git.paths.length} uncommitted`);
    } else if (target.git.kind === 'unavailable' && !target.error) {
      parts.push('not a git repo');
    }
    this.description = parts.join(', ');
    this.iconPath = new vscode.ThemeIcon(
      target.error ? 'error' : target.git.kind === 'clean' ? 'repo' : 'warning'
    );
    this.tooltip = describeTarget(target);
  }
}

/** A planned change with a checkbox. */
export class ChangeNode extends vscode.TreeItem {
  /**
   * @param plan Plan the change belongs to.
   * @param target Target the change applies to.
   * @param change Planned change.
   */
  constructor(
    readonly plan: MigrationPlan,
    readonly target: TargetPlan,
    readonly change: PlannedChange
  ) {
    super(change.relPath, vscode.TreeItemCollapsibleState.None);
    this.id = `change:${target.repo.id}:${change.relPath}`;
    this.contextValue = `asyncChange.${change.kind}`;
    this.description = KIND_LABELS[change.kind];
    this.iconPath = new vscode.ThemeIcon(KIND_ICONS[change.kind]);
    this.checkboxState = change.selected ? vscode.TreeItemCheckboxState.Checked : vscode.TreeItemCheckboxState.Unchecked;
    this.tooltip = `${KIND_LABELS[change.kind]} ${change.relPath} in ${target.repo.label} from ${plan.master.label}`;
    this.command = { command: COMMANDS.migrateOpenChange, title: 'Open Change Diff', arguments: [this] };
  }
}

/** An informational or error item. */
export class MigrationMessageNode extends vscode.TreeItem {
  /**
   * @param label Message text.
   * @param icon Codicon id.
   */
  constructor(label: string, icon: string) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon(icon);
    this.tooltip = label;
  }
}

/** Any item in the Migration view. */
export type MigrationNode = TargetNode | ChangeNode | MigrationMessageNode;

const KIND_LABELS: Record<ChangeKind, string> = { create: 'create', update: 'update', delete: 'delete' };
const KIND_ICONS: Record<ChangeKind, string> = { create: 'diff-added', update: 'diff-modified', delete: 'diff-removed' };

/** Supplies the Migration view's items from the current plan. */
export class MigrationTreeProvider implements vscode.TreeDataProvider<MigrationNode>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<MigrationNode | undefined | void>();
  private plan: MigrationPlan | undefined;

  /** Fires when items should re-render. */
  readonly onDidChangeTreeData = this.emitter.event;

  /** The plan currently shown, if any. */
  get currentPlan(): MigrationPlan | undefined {
    return this.plan;
  }

  /**
   * Shows a plan, or clears the view when given undefined.
   * @param plan Plan to show.
   */
  setPlan(plan: MigrationPlan | undefined): void {
    this.plan = plan;
    this.emitter.fire();
  }

  /**
   * Re-renders the whole view after ticked state changed.
   */
  refresh(): void {
    this.emitter.fire();
  }

  /**
   * Returns the item itself; items are built fully in `getChildren`.
   * @param node Tree item.
   */
  getTreeItem(node: MigrationNode): vscode.TreeItem {
    return node;
  }

  /**
   * Returns targets at the top level and their changes below them.
   * @param node Parent item, or undefined for the top level.
   */
  getChildren(node?: MigrationNode): MigrationNode[] {
    const plan = this.plan;
    if (!plan) {
      return [];
    }
    if (!node) {
      if (plan.targets.length === 0) {
        return [new MigrationMessageNode('The workflow has no repos besides the master', 'info')];
      }
      return plan.targets.map((target) => new TargetNode(target));
    }
    if (node instanceof TargetNode) {
      if (node.target.error) {
        return [new MigrationMessageNode(node.target.error, 'error')];
      }
      if (node.target.changes.length === 0) {
        return [new MigrationMessageNode('Already matches the master', 'check')];
      }
      return node.target.changes.map((change) => new ChangeNode(plan, node.target, change));
    }
    return [];
  }

  /**
   * Releases the event emitter.
   */
  dispose(): void {
    this.emitter.dispose();
  }
}

/**
 * Builds the tooltip of a target item.
 * @param target Target plan.
 */
function describeTarget(target: TargetPlan): string {
  const lines = [target.repo.path];
  if (target.error) {
    lines.push(`Cannot scan: ${target.error}`);
  }
  if (target.git.kind === 'dirty') {
    lines.push('Uncommitted changes in workflow files:', ...target.git.paths.map((p) => `  ${p}`));
  } else if (target.git.kind === 'unavailable' && !target.error) {
    lines.push(`Git status unavailable: ${target.git.reason}`);
  }
  return lines.join('\n');
}

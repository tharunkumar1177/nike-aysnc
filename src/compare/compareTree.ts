/**
 * Tree items and data provider for the Compare view: workflows at the top level and, under a
 * workflow with a selected pair, every file that differs between the two repos.
 */
import * as vscode from 'vscode';
import { COMMANDS } from '../constants';
import { toAbsolutePath } from '../fileset/paths';
import type { PairEntry, PairState } from '../fileset/status';
import type { RegistryService } from '../registry/registryService';
import type { RepoEntry, WorkflowEntry } from '../registry/types';
import type { CompareModel, ResolvedPair } from './compareModel';

/** A workflow item. */
export class WorkflowNode extends vscode.TreeItem {
  /**
   * @param workflow Workflow shown by this item.
   * @param pair Selected pair, if any.
   * @param master Master repo, if registered.
   */
  constructor(
    readonly workflow: WorkflowEntry,
    readonly pair: ResolvedPair | undefined,
    master: RepoEntry | undefined
  ) {
    super(workflow.label, vscode.TreeItemCollapsibleState.Expanded);
    this.id = `workflow:${workflow.id}`;
    this.iconPath = new vscode.ThemeIcon('list-tree');
    this.contextValue = pair ? 'asyncWorkflow.paired' : 'asyncWorkflow';
    this.description = pair ? `${pair.left.label} <-> ${pair.right.label}` : `${workflow.repos.length} repos`;
    this.tooltip = new vscode.MarkdownString(
      [
        `**${workflow.label}** (\`${workflow.id}\`)`,
        `Master: ${master?.label ?? workflow.master}`,
        `Include: ${workflow.include.map((p) => `\`${p}\``).join(', ')}`,
        `Exclude: ${workflow.exclude.length ? workflow.exclude.map((p) => `\`${p}\``).join(', ') : 'none'}`
      ].join('\n\n')
    );
  }
}

/** A file that differs between the two repos of a pair. */
export class FileNode extends vscode.TreeItem {
  /**
   * @param workflowId Workflow the file belongs to.
   * @param entry Pair comparison for the file.
   * @param pair Pair the entry was computed for.
   */
  constructor(
    readonly workflowId: string,
    readonly entry: PairEntry,
    readonly pair: ResolvedPair
  ) {
    super(entry.relPath, vscode.TreeItemCollapsibleState.None);
    this.id = `file:${workflowId}:${pair.left.id}:${pair.right.id}:${entry.relPath}`;
    this.contextValue = `asyncFile.${entry.state}`;
    this.description = describeState(entry.state, pair);
    const existing = entry.state === 'rightOnly' ? pair.right : pair.left;
    this.resourceUri = vscode.Uri.file(toAbsolutePath(existing.path, entry.relPath));
    this.tooltip = `${entry.relPath}\n${this.description}`;
    this.command = { command: COMMANDS.compareOpenDiff, title: 'Open Diff', arguments: [this] };
  }
}

/** An informational or error item. */
export class MessageNode extends vscode.TreeItem {
  /**
   * @param label Message text.
   * @param icon Codicon id.
   * @param command Optional command to run on click.
   */
  constructor(label: string, icon: string, command?: vscode.Command) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon(icon);
    this.tooltip = label;
    this.command = command;
    this.contextValue = 'asyncMessage';
  }
}

/** Any item in the Compare view. */
export type CompareNode = WorkflowNode | FileNode | MessageNode;

/** Supplies the Compare view's items from the registry and the compare model. */
export class CompareTreeProvider implements vscode.TreeDataProvider<CompareNode>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  private readonly subscription: vscode.Disposable;

  /** Fires when the whole tree should re-render. */
  readonly onDidChangeTreeData = this.emitter.event;

  /**
   * @param registry Registry state.
   * @param model Compare session state.
   */
  constructor(
    private readonly registry: RegistryService,
    private readonly model: CompareModel
  ) {
    this.subscription = model.onDidChange(() => this.emitter.fire());
  }

  /**
   * Returns the item itself; items are built fully in `getChildren`.
   * @param node Tree item.
   */
  getTreeItem(node: CompareNode): vscode.TreeItem {
    return node;
  }

  /**
   * Returns workflows at the top level and differing files under a paired workflow.
   * @param node Parent item, or undefined for the top level.
   */
  async getChildren(node?: CompareNode): Promise<CompareNode[]> {
    if (!node) {
      return this.rootNodes();
    }
    if (node instanceof WorkflowNode) {
      return this.workflowChildren(node.workflow);
    }
    return [];
  }

  /**
   * Returns the differing files of a workflow's pair, for tests and other programmatic callers.
   * @param workflowId Workflow id.
   */
  async fileNodes(workflowId: string): Promise<FileNode[]> {
    const result = await this.model.entries(workflowId);
    if (result.kind === 'error') {
      throw new Error(result.message);
    }
    return result.entries.map((entry) => new FileNode(workflowId, entry, result.pair));
  }

  /**
   * Releases the event emitter and the model subscription.
   */
  dispose(): void {
    this.subscription.dispose();
    this.emitter.dispose();
  }

  /**
   * Returns registry problems, or one item per workflow. An empty list shows the welcome content.
   */
  private rootNodes(): CompareNode[] {
    if (this.registry.errors.length > 0) {
      return [
        ...this.registry.errors.map((error) => new MessageNode(error, 'error')),
        new MessageNode('Open the registry to fix these problems', 'json', {
          command: COMMANDS.openRegistry,
          title: 'Open Registry'
        })
      ];
    }
    const workflows = this.registry.registry?.workflows ?? [];
    return workflows.map(
      (workflow) => new WorkflowNode(workflow, this.model.getPair(workflow), this.registry.findRepo(workflow.master))
    );
  }

  /**
   * Returns the children of a workflow item.
   * @param workflow Workflow.
   */
  private async workflowChildren(workflow: WorkflowEntry): Promise<CompareNode[]> {
    if (workflow.repos.length < 2) {
      return [new MessageNode('Add a second repo to this workflow to compare', 'info', {
        command: COMMANDS.openRegistry,
        title: 'Open Registry'
      })];
    }
    if (!this.model.getPair(workflow)) {
      return [new MessageNode('Choose two repos to compare', 'arrow-both', {
        command: COMMANDS.compareSelectPair,
        title: 'Choose Repos to Compare',
        arguments: [workflow.id]
      })];
    }
    const result = await this.model.entries(workflow.id);
    if (result.kind === 'error') {
      return [new MessageNode(result.message, 'error')];
    }
    if (result.entries.length === 0) {
      return [new MessageNode('No differences', 'check')];
    }
    return result.entries.map((entry) => new FileNode(workflow.id, entry, result.pair));
  }
}

/**
 * Describes a pair state for display.
 * @param state Pair state.
 * @param pair Pair the state refers to.
 */
function describeState(state: PairState, pair: ResolvedPair): string {
  switch (state) {
    case 'modified':
      return 'modified';
    case 'leftOnly':
      return `only in ${pair.left.label}`;
    case 'rightOnly':
      return `only in ${pair.right.label}`;
    case 'identical':
      return 'identical';
  }
}

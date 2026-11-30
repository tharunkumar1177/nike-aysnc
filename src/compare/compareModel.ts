/**
 * Session state for the Compare view: the repo pair chosen for each workflow and a cache of pair
 * comparisons. Nothing here is persisted.
 */
import * as vscode from 'vscode';
import type { OperationTimer } from '../diagnostics/timing';
import { errorMessage } from '../fsutil/atomicWrite';
import { createFileSetMatcher, type FileSetMatcher } from '../fileset/match';
import { snapshotFileSet } from '../fileset/snapshot';
import { comparePair, type PairEntry } from '../fileset/status';
import type { RegistryService } from '../registry/registryService';
import type { RepoEntry, WorkflowEntry } from '../registry/types';

/** The two repos being compared; the right side is the editable one. */
export interface ResolvedPair {
  readonly left: RepoEntry;
  readonly right: RepoEntry;
}

/** Comparison of one workflow's pair: the non-identical entries, or the reason it failed. */
export type PairResult =
  | { readonly kind: 'ok'; readonly pair: ResolvedPair; readonly entries: readonly PairEntry[] }
  | { readonly kind: 'error'; readonly message: string };

/** Repo ids of a selected pair. */
interface PairSelection {
  readonly leftId: string;
  readonly rightId: string;
}

/** Holds pair selections and cached comparisons, and announces changes. */
export class CompareModel implements vscode.Disposable {
  private readonly selections = new Map<string, PairSelection>();
  private readonly results = new Map<string, Promise<PairResult>>();
  private readonly matchers = new WeakMap<WorkflowEntry, FileSetMatcher>();
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  private readonly pairsEmitter = new vscode.EventEmitter<void>();
  private readonly disposables: vscode.Disposable[];

  /** Fires when the tree should re-render: a pair, a comparison, or the registry changed. */
  readonly onDidChange = this.changeEmitter.event;
  /** Fires when the set of selected pairs changed, so watchers can follow. */
  readonly onDidChangePairs = this.pairsEmitter.event;

  /**
   * @param registry Registry state.
   * @param timer Operation timer for comparisons.
   */
  constructor(
    private readonly registry: RegistryService,
    private readonly timer: OperationTimer
  ) {
    this.disposables = [
      this.changeEmitter,
      this.pairsEmitter,
      registry.onDidChange(() => this.handleRegistryChange())
    ];
  }

  /**
   * Returns the selected pair of a workflow, or undefined when none is selected or it is no longer valid.
   * @param workflow Workflow to look up.
   */
  getPair(workflow: WorkflowEntry): ResolvedPair | undefined {
    const selection = this.selections.get(workflow.id);
    if (!selection || !workflow.repos.includes(selection.leftId) || !workflow.repos.includes(selection.rightId)) {
      return undefined;
    }
    const left = this.registry.findRepo(selection.leftId);
    const right = this.registry.findRepo(selection.rightId);
    return left && right ? { left, right } : undefined;
  }

  /**
   * Selects the repos to compare for a workflow.
   * @param workflowId Workflow id.
   * @param leftId Repo id for the left side.
   * @param rightId Repo id for the right, editable side.
   */
  setPair(workflowId: string, leftId: string, rightId: string): ResolvedPair {
    const workflow = this.requireWorkflow(workflowId);
    if (leftId === rightId) {
      throw new Error('Choose two different repos to compare.');
    }
    for (const id of [leftId, rightId]) {
      if (!workflow.repos.includes(id)) {
        throw new Error(`Repo "${id}" is not in workflow "${workflow.label}".`);
      }
    }
    this.selections.set(workflowId, { leftId, rightId });
    const pair = this.getPair(workflow);
    if (!pair) {
      this.selections.delete(workflowId);
      throw new Error(`Workflow "${workflow.label}" refers to a repo that is not registered.`);
    }
    this.results.delete(workflowId);
    this.pairsEmitter.fire();
    this.changeEmitter.fire();
    return pair;
  }

  /**
   * Swaps the left and right repos of a workflow's pair.
   * @param workflowId Workflow id.
   */
  swap(workflowId: string): ResolvedPair {
    const pair = this.getPair(this.requireWorkflow(workflowId));
    if (!pair) {
      throw new Error('Choose two repos to compare first.');
    }
    return this.setPair(workflowId, pair.right.id, pair.left.id);
  }

  /**
   * Returns every workflow that has a valid pair, with the pair.
   */
  pairedWorkflows(): { workflow: WorkflowEntry; pair: ResolvedPair }[] {
    const workflows = this.registry.registry?.workflows ?? [];
    return workflows.flatMap((workflow) => {
      const pair = this.getPair(workflow);
      return pair ? [{ workflow, pair }] : [];
    });
  }

  /**
   * Returns the file-set matcher of a workflow, cached per registry load.
   * @param workflow Workflow.
   */
  matcherFor(workflow: WorkflowEntry): FileSetMatcher {
    let matcher = this.matchers.get(workflow);
    if (!matcher) {
      matcher = createFileSetMatcher(workflow.include, workflow.exclude);
      this.matchers.set(workflow, matcher);
    }
    return matcher;
  }

  /**
   * Returns the comparison of a workflow's pair, computing it when the cache is empty.
   * @param workflowId Workflow id.
   */
  entries(workflowId: string): Promise<PairResult> {
    const workflow = this.registry.findWorkflow(workflowId);
    const pair = workflow ? this.getPair(workflow) : undefined;
    if (!workflow || !pair) {
      return Promise.resolve({ kind: 'error', message: 'Choose two repos to compare first.' });
    }
    let result = this.results.get(workflowId);
    if (!result) {
      result = this.compute(workflow, pair);
      this.results.set(workflowId, result);
    }
    return result;
  }

  /**
   * Drops cached comparisons and asks the tree to re-render.
   * @param workflowIds Workflows to drop; all workflows when omitted.
   */
  invalidate(workflowIds?: Iterable<string>): void {
    if (workflowIds) {
      for (const id of workflowIds) {
        this.results.delete(id);
      }
    } else {
      this.results.clear();
    }
    this.changeEmitter.fire();
  }

  /**
   * Releases event emitters and listeners.
   */
  dispose(): void {
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /**
   * Snapshots both repos and keeps the non-identical entries.
   * @param workflow Workflow.
   * @param pair Pair to compare.
   */
  private async compute(workflow: WorkflowEntry, pair: ResolvedPair): Promise<PairResult> {
    try {
      const matcher = this.matcherFor(workflow);
      const [left, right] = await this.timer.measure(`compare.snapshot ${workflow.id}`, () =>
        Promise.all([snapshotFileSet(pair.left.path, matcher), snapshotFileSet(pair.right.path, matcher)])
      );
      return { kind: 'ok', pair, entries: comparePair(left, right).filter((entry) => entry.state !== 'identical') };
    } catch (error) {
      return { kind: 'error', message: errorMessage(error) };
    }
  }

  /**
   * Returns a workflow from the current registry or throws.
   * @param workflowId Workflow id.
   */
  private requireWorkflow(workflowId: string): WorkflowEntry {
    const workflow = this.registry.findWorkflow(workflowId);
    if (!workflow) {
      throw new Error(`Unknown workflow "${workflowId}".`);
    }
    return workflow;
  }

  /**
   * Drops pairs that the new registry no longer supports and clears every cached comparison.
   */
  private handleRegistryChange(): void {
    for (const workflowId of [...this.selections.keys()]) {
      const workflow = this.registry.findWorkflow(workflowId);
      if (!workflow || !this.getPair(workflow)) {
        this.selections.delete(workflowId);
      }
    }
    this.results.clear();
    this.pairsEmitter.fire();
    this.changeEmitter.fire();
  }
}

/**
 * Watches the file-set roots of every selected pair and refreshes a workflow's comparison when a
 * file in its file set changes on disk. Only the walk roots are watched, so churn elsewhere in a
 * repo (`.git`, `node_modules`, build output) never reaches the extension host.
 */
import * as vscode from 'vscode';
import { guard } from '../diagnostics/guard';
import type { DiagnosticsLog } from '../diagnostics/logger';
import type { OperationTimer } from '../diagnostics/timing';
import { mergeWalkRoots, type FileSetMatcher, type WalkRoot } from '../fileset/match';
import { toRelativePath } from '../fileset/paths';
import { pathKey } from '../registry/validate';
import type { CompareModel } from './compareModel';
import { watchSpecs, type WatchSpec } from './watchSpecs';

/** Delay that groups bursts of file events into one refresh. */
const REFRESH_DEBOUNCE_MS = 300;

/** Counters that show how much file activity the watchers see. */
export interface WatcherStats {
  /** Watchers currently active. */
  readonly watched: readonly WatchSpec[];
  /** File events received in this session. */
  readonly eventsReceived: number;
  /** Refreshes the events caused. */
  readonly refreshes: number;
}

/** Keeps file system watchers in step with the selected pairs. */
export class CompareWatcher implements vscode.Disposable {
  private readonly watches = new Map<string, { readonly spec: WatchSpec; readonly disposable: vscode.Disposable }>();
  private readonly pending = new Set<string>();
  private readonly subscription: vscode.Disposable;
  private timer: NodeJS.Timeout | undefined;
  private eventsSinceFlush = 0;
  private eventsReceived = 0;
  private refreshes = 0;

  /**
   * @param model Compare session state.
   * @param log Logger for handler failures and event counts.
   * @param operations Operation timer for refreshes.
   */
  constructor(
    private readonly model: CompareModel,
    private readonly log: DiagnosticsLog,
    private readonly operations: OperationTimer
  ) {
    this.subscription = model.onDidChangePairs(guard(log, 'compare.watcherSync', () => this.sync()));
    this.sync();
  }

  /** Active watchers and event counters. */
  get stats(): WatcherStats {
    return {
      watched: [...this.watches.values()].map((watch) => watch.spec),
      eventsReceived: this.eventsReceived,
      refreshes: this.refreshes
    };
  }

  /**
   * Starts watchers for the walk roots of newly paired repos and stops watchers that no pair needs.
   */
  sync(): void {
    const rootsByRepo = new Map<string, { repoRoot: string; roots: WalkRoot[] }>();
    for (const { workflow, pair } of this.model.pairedWorkflows()) {
      const roots = this.model.matcherFor(workflow).roots;
      for (const repo of [pair.left, pair.right]) {
        const key = pathKey(repo.path);
        const entry = rootsByRepo.get(key) ?? { repoRoot: repo.path, roots: [] };
        entry.roots.push(...roots);
        rootsByRepo.set(key, entry);
      }
    }
    const wanted = new Map<string, WatchSpec>();
    for (const { repoRoot, roots } of rootsByRepo.values()) {
      for (const spec of watchSpecs(repoRoot, mergeWalkRoots(roots))) {
        wanted.set(`${pathKey(spec.base)}|${spec.pattern}`, spec);
      }
    }
    for (const [key, watch] of this.watches) {
      if (!wanted.has(key)) {
        watch.disposable.dispose();
        this.watches.delete(key);
      }
    }
    for (const [key, spec] of wanted) {
      if (!this.watches.has(key)) {
        this.watches.set(key, { spec, disposable: this.watch(spec) });
      }
    }
    this.log.trace(`Compare watchers: ${this.watches.size} active`);
  }

  /**
   * Stops every watcher and pending refresh.
   */
  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.subscription.dispose();
    for (const watch of this.watches.values()) {
      watch.disposable.dispose();
    }
    this.watches.clear();
  }

  /**
   * Creates one file system watcher.
   * @param spec Folder and glob to watch.
   */
  private watch(spec: WatchSpec): vscode.Disposable {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(spec.base), spec.pattern));
    const handle = guard(this.log, 'compare.watcherEvent', (uri: vscode.Uri) => this.handleEvent(spec.repoRoot, uri));
    return vscode.Disposable.from(watcher, watcher.onDidCreate(handle), watcher.onDidChange(handle), watcher.onDidDelete(handle));
  }

  /**
   * Queues a refresh for every paired workflow whose file set contains the changed path.
   * @param root Repo folder the event belongs to.
   * @param uri Changed file.
   */
  private handleEvent(root: string, uri: vscode.Uri): void {
    this.eventsReceived++;
    this.eventsSinceFlush++;
    const relPath = toRelativePath(root, uri.fsPath);
    if (relPath === undefined) {
      return;
    }
    this.restartWatchesAt(uri.fsPath);
    const rootKey = pathKey(root);
    for (const { workflow, pair } of this.model.pairedWorkflows()) {
      const inPair = pathKey(pair.left.path) === rootKey || pathKey(pair.right.path) === rootKey;
      if (inPair && affectsFileSet(this.model.matcherFor(workflow), relPath)) {
        this.pending.add(workflow.id);
      }
    }
    if (this.pending.size > 0 && !this.timer) {
      this.timer = setTimeout(guard(this.log, 'compare.watcherFlush', () => this.flush()), REFRESH_DEBOUNCE_MS);
    }
  }

  /**
   * Recreates the watchers anchored at a folder that was just created or deleted, so a watcher
   * started before its folder existed attaches to the new folder.
   * @param folder Absolute path from a file event.
   */
  private restartWatchesAt(folder: string): void {
    const folderKey = pathKey(folder);
    for (const [key, watch] of this.watches) {
      if (pathKey(watch.spec.base) === folderKey) {
        watch.disposable.dispose();
        this.watches.set(key, { spec: watch.spec, disposable: this.watch(watch.spec) });
      }
    }
  }

  /**
   * Refreshes the queued workflows.
   */
  private flush(): void {
    this.timer = undefined;
    const workflowIds = [...this.pending];
    const events = this.eventsSinceFlush;
    this.pending.clear();
    this.eventsSinceFlush = 0;
    this.refreshes++;
    this.log.trace(`Compare refresh of ${workflowIds.join(', ')} after ${events} file event(s)`);
    this.operations.measure('compare.watcherFlush', () => this.model.invalidate(workflowIds));
  }
}

/**
 * Returns whether a change at `relPath` can alter the file set: the path is a member, or it is a
 * folder that contains a walk root, as when a whole folder is deleted.
 * @param matcher File-set matcher.
 * @param relPath Repo-relative path of the changed file or folder.
 */
function affectsFileSet(matcher: FileSetMatcher, relPath: string): boolean {
  return matcher.includes(relPath) ||
    matcher.roots.some((root) => root.path === relPath || root.path.startsWith(`${relPath}/`));
}

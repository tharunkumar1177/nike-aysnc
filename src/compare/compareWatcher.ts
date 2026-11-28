/**
 * Watches the repos of every selected pair and refreshes a workflow's comparison when a file in
 * its file set changes on disk.
 */
import * as vscode from 'vscode';
import type { FileSetMatcher } from '../fileset/match';
import { toRelativePath } from '../fileset/paths';
import { pathKey } from '../registry/validate';
import type { CompareModel } from './compareModel';

/** Delay that groups bursts of file events into one refresh. */
const REFRESH_DEBOUNCE_MS = 300;

/** One file system watcher per watched repo folder. */
interface RepoWatch {
  readonly root: string;
  readonly disposable: vscode.Disposable;
}

/** Keeps file system watchers in step with the selected pairs. */
export class CompareWatcher implements vscode.Disposable {
  private readonly watches = new Map<string, RepoWatch>();
  private readonly pending = new Set<string>();
  private readonly subscription: vscode.Disposable;
  private timer: NodeJS.Timeout | undefined;

  /**
   * @param model Compare session state.
   */
  constructor(private readonly model: CompareModel) {
    this.subscription = model.onDidChangePairs(() => this.sync());
    this.sync();
  }

  /**
   * Starts watchers for newly paired repos and stops watchers for repos no longer in a pair.
   */
  sync(): void {
    const wanted = new Map<string, string>();
    for (const { pair } of this.model.pairedWorkflows()) {
      for (const repo of [pair.left, pair.right]) {
        wanted.set(pathKey(repo.path), repo.path);
      }
    }
    for (const [key, watch] of this.watches) {
      if (!wanted.has(key)) {
        watch.disposable.dispose();
        this.watches.delete(key);
      }
    }
    for (const [key, root] of wanted) {
      if (!this.watches.has(key)) {
        this.watches.set(key, { root, disposable: this.watch(root) });
      }
    }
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
   * Creates a recursive watcher on a repo folder.
   * @param root Absolute repo folder.
   */
  private watch(root: string): vscode.Disposable {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(root), '**/*'));
    const handle = (uri: vscode.Uri): void => this.handleEvent(root, uri);
    return vscode.Disposable.from(watcher, watcher.onDidCreate(handle), watcher.onDidChange(handle), watcher.onDidDelete(handle));
  }

  /**
   * Queues a refresh for every paired workflow whose file set contains the changed path.
   * @param root Repo folder the event came from.
   * @param uri Changed file.
   */
  private handleEvent(root: string, uri: vscode.Uri): void {
    const relPath = toRelativePath(root, uri.fsPath);
    if (relPath === undefined) {
      return;
    }
    const rootKey = pathKey(root);
    for (const { workflow, pair } of this.model.pairedWorkflows()) {
      const inPair = pathKey(pair.left.path) === rootKey || pathKey(pair.right.path) === rootKey;
      if (inPair && affectsFileSet(this.model.matcherFor(workflow), relPath)) {
        this.pending.add(workflow.id);
      }
    }
    if (this.pending.size > 0 && !this.timer) {
      this.timer = setTimeout(() => this.flush(), REFRESH_DEBOUNCE_MS);
    }
  }

  /**
   * Refreshes the queued workflows.
   */
  private flush(): void {
    this.timer = undefined;
    const workflowIds = [...this.pending];
    this.pending.clear();
    this.model.invalidate(workflowIds);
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

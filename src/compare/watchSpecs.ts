/**
 * Decides which folders and globs the Compare watcher watches for a repo, from the walk roots of
 * the workflows paired with it.
 */
import * as path from 'node:path';
import type { WalkRoot } from '../fileset/match';
import { toAbsolutePath } from '../fileset/paths';

/** One file system watcher: a folder and the glob it watches, relative to that folder. */
export interface WatchSpec {
  /** Repo folder the watched paths belong to. */
  readonly repoRoot: string;
  /** Absolute folder the watcher is anchored at. */
  readonly base: string;
  /** Glob relative to `base`. */
  readonly pattern: string;
}

/**
 * Returns the watchers that cover a repo's walk roots. A folder root gets a recursive watcher on
 * the folder and a non-recursive one on its parent, which reports the folder itself being created
 * or deleted. A file root gets a non-recursive watcher on its folder. Only a root at the repo
 * folder itself needs a recursive watcher on the whole repo.
 * @param repoRoot Absolute repo folder.
 * @param roots Merged walk roots of every workflow paired with this repo.
 */
export function watchSpecs(repoRoot: string, roots: readonly WalkRoot[]): WatchSpec[] {
  const specs: WatchSpec[] = [];
  for (const root of roots) {
    if (root.path === '') {
      specs.push({ repoRoot, base: repoRoot, pattern: '**/*' });
      continue;
    }
    const absolute = toAbsolutePath(repoRoot, root.path);
    specs.push({ repoRoot, base: path.dirname(absolute), pattern: path.basename(absolute) });
    if (!root.isFile) {
      specs.push({ repoRoot, base: absolute, pattern: '**/*' });
    }
  }
  return specs;
}

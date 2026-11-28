/**
 * Lists the files of a file set in one repo folder by walking only the matcher's roots.
 */
import { promises as fs, type Dirent, type Stats } from 'node:fs';
import { errorCode } from '../fsutil/atomicWrite';
import type { FileSetMatcher } from './match';
import { compareRelPaths, toAbsolutePath } from './paths';

/** Folder names the walk never descends into. */
export const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set(['.git', 'node_modules']);

/**
 * Returns the sorted repo-relative paths of every regular file in the file set.
 * @param root Absolute repo folder.
 * @param matcher File-set matcher.
 * @throws Error when the repo folder does not exist.
 */
export async function listFileSet(root: string, matcher: FileSetMatcher): Promise<string[]> {
  const rootStat = await statOrUndefined(root);
  if (!rootStat?.isDirectory()) {
    throw new Error(`Repo folder not found: ${root}`);
  }
  const found = new Set<string>();
  for (const walkRoot of matcher.roots) {
    if (walkRoot.isFile) {
      const stat = await statOrUndefined(toAbsolutePath(root, walkRoot.path), true);
      if (stat?.isFile() && matcher.includes(walkRoot.path)) {
        found.add(walkRoot.path);
      }
    } else {
      await walkFolder(root, walkRoot.path, matcher, found);
    }
  }
  return [...found].sort(compareRelPaths);
}

/**
 * Recursively collects matching regular files under a folder. Symlinks are not followed.
 * @param root Absolute repo folder.
 * @param relFolder Repo-relative folder to walk.
 * @param matcher File-set matcher.
 * @param found Result sink.
 */
async function walkFolder(root: string, relFolder: string, matcher: FileSetMatcher, found: Set<string>): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(toAbsolutePath(root, relFolder), { withFileTypes: true });
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return;
    }
    throw error;
  }
  for (const entry of entries) {
    const relPath = relFolder ? `${relFolder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) {
        await walkFolder(root, relPath, matcher, found);
      }
    } else if (entry.isFile() && matcher.includes(relPath)) {
      found.add(relPath);
    }
  }
}

/**
 * Returns file information, or undefined when the path does not exist.
 * @param absPath Absolute path.
 * @param noFollow Use lstat so a symlink is reported as a symlink.
 */
async function statOrUndefined(absPath: string, noFollow = false): Promise<Stats | undefined> {
  try {
    return noFollow ? await fs.lstat(absPath) : await fs.stat(absPath);
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return undefined;
    }
    throw error;
  }
}

/**
 * Conversion between absolute paths and the repo-relative POSIX paths that identify files in a
 * file set. A relative path never starts with a slash, never contains `..` or `.` segments, and
 * always uses `/` as its separator, on every platform.
 */
import * as path from 'node:path';

/**
 * Joins a repo root and a repo-relative POSIX path into an absolute path.
 * Throws when the relative path could escape the root.
 * @param root Absolute repo folder.
 * @param relPath Repo-relative POSIX path; an empty string means the root itself.
 */
export function toAbsolutePath(root: string, relPath: string): string {
  if (relPath === '') {
    return root;
  }
  const segments = relPath.split('/');
  if (relPath.startsWith('/') || segments.some((s) => s === '' || s === '.' || s === '..') || relPath.includes('\\')) {
    throw new Error(`Invalid repo-relative path: ${relPath}`);
  }
  return path.join(root, ...segments);
}

/**
 * Converts an absolute path into a repo-relative POSIX path.
 * @param root Absolute repo folder.
 * @param absPath Absolute path to convert.
 * @returns The relative path, or undefined when `absPath` is the root itself or lies outside it.
 */
export function toRelativePath(root: string, absPath: string): string | undefined {
  const relative = path.relative(root, absPath);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    return undefined;
  }
  return relative.split(path.sep).join('/');
}

/**
 * Orders repo-relative paths by code unit, which keeps listings stable across platforms.
 * @param a First path.
 * @param b Second path.
 */
export function compareRelPaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

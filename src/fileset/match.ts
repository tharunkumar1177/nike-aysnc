/**
 * Builds a workflow's file-set matcher from its include and exclude patterns, plus the minimal
 * set of walk roots that can contain matching files.
 */
import picomatch from 'picomatch';
import { TEMP_FILE_SUFFIX } from '../fsutil/atomicWrite';

/** A place where the walk starts: a folder to descend into or a single file to check. */
export interface WalkRoot {
  /** Repo-relative POSIX path; an empty string is the repo folder itself. */
  readonly path: string;
  /** True when the root names a single file rather than a folder. */
  readonly isFile: boolean;
}

/** Decides file-set membership for repo-relative POSIX paths. */
export interface FileSetMatcher {
  /**
   * Returns whether a repo-relative POSIX path belongs to the file set.
   * @param relPath Path to test.
   */
  includes(relPath: string): boolean;
  /** Folders and files that together contain every possible member. */
  readonly roots: readonly WalkRoot[];
}

type PicomatchOptions = NonNullable<Parameters<typeof picomatch>[1]>;

/** POSIX semantics on every platform, and dot files match like any other file. */
const MATCH_OPTIONS = { dot: true, windows: false } as PicomatchOptions;

/**
 * Creates a matcher for validated include and exclude patterns.
 * @param include Patterns that select files; an empty list selects nothing.
 * @param exclude Patterns removed from the selection.
 */
export function createFileSetMatcher(include: readonly string[], exclude: readonly string[]): FileSetMatcher {
  const isIncluded = include.length > 0 ? picomatch([...include], MATCH_OPTIONS) : () => false;
  const isExcluded = exclude.length > 0 ? picomatch([...exclude], MATCH_OPTIONS) : () => false;
  return {
    includes: (relPath: string) =>
      relPath.length > 0 && !relPath.endsWith(TEMP_FILE_SUFFIX) && isIncluded(relPath) && !isExcluded(relPath),
    roots: computeWalkRoots(include)
  };
}

/**
 * Derives walk roots from include patterns: the static base folder of each glob, or the file named
 * by a plain pattern. Roots inside another folder root are dropped.
 * @param include Include patterns.
 */
export function computeWalkRoots(include: readonly string[]): WalkRoot[] {
  return mergeWalkRoots(include.map((pattern): WalkRoot => {
    const info = picomatch.scan(pattern, MATCH_OPTIONS);
    return info.isGlob
      ? { path: trimSlashes(info.base), isFile: false }
      : { path: trimSlashes(pattern), isFile: true };
  }));
}

/**
 * Removes duplicate roots and roots inside a folder root, and sorts the rest.
 * @param input Walk roots, possibly from several file sets.
 */
export function mergeWalkRoots(input: readonly WalkRoot[]): WalkRoot[] {
  const unique = new Map<string, WalkRoot>();
  for (const root of input) {
    unique.set(`${root.isFile ? 'f' : 'd'}:${root.path}`, root);
  }
  const roots = [...unique.values()];
  const folders = roots.filter((root) => !root.isFile);
  return roots
    .filter((root) => !folders.some((folder) => folder !== root && isInside(root.path, folder.path)))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : Number(a.isFile) - Number(b.isFile)));
}

/**
 * Returns whether `child` equals `folder` or lies inside it.
 * @param child Repo-relative path.
 * @param folder Repo-relative folder path; empty means the repo folder.
 */
function isInside(child: string, folder: string): boolean {
  return folder === '' || child === folder || child.startsWith(`${folder}/`);
}

/**
 * Removes leading and trailing slashes and a leading `./`.
 * @param value Path text.
 */
function trimSlashes(value: string): string {
  return value.replace(/^(\.\/)+/, '').replace(/^\/+|\/+$/g, '');
}

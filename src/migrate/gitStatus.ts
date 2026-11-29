/**
 * Detects uncommitted changes inside a workflow's file set with read-only git commands, so the
 * user knows whether git can undo a migration.
 */
import { execFile } from 'node:child_process';
import type { FileSetMatcher } from '../fileset/match';
import { errorMessage } from '../fsutil/atomicWrite';

/** Result of checking a repo for uncommitted changes in its file set. */
export type GitCheck =
  | { readonly kind: 'clean' }
  | { readonly kind: 'dirty'; readonly paths: readonly string[] }
  | { readonly kind: 'unavailable'; readonly reason: string };

/** Runs git with arguments in a folder and resolves with standard output. */
export type GitRunner = (args: readonly string[], cwd: string) => Promise<string>;

/**
 * Runs the `git` executable found on the PATH.
 * @param args Git arguments.
 * @param cwd Working folder.
 */
export const runGit: GitRunner = (args, cwd) =>
  new Promise((resolve, reject) => {
    execFile('git', [...args], { cwd, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(String(stderr).trim() || error.message));
      } else {
        resolve(String(stdout));
      }
    });
  });

/**
 * Lists uncommitted changes (staged, unstaged, and untracked) inside a repo's file set.
 * Works when the repo folder is a subfolder of a git work tree.
 * @param root Absolute repo folder.
 * @param matcher File-set matcher.
 * @param git Git runner.
 */
export async function checkUncommitted(root: string, matcher: FileSetMatcher, git: GitRunner = runGit): Promise<GitCheck> {
  let prefix: string;
  let output: string;
  try {
    prefix = (await git(['rev-parse', '--show-prefix'], root)).trim();
    output = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'], root);
  } catch (error) {
    return { kind: 'unavailable', reason: errorMessage(error) };
  }
  const paths = parsePorcelainZ(output)
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice(prefix.length))
    .filter((relPath) => matcher.includes(relPath));
  return paths.length > 0 ? { kind: 'dirty', paths: [...new Set(paths)].sort() } : { kind: 'clean' };
}

/**
 * Parses `git status --porcelain=v1 -z` output into work-tree-relative paths. For renames and
 * copies both the new and the original path are returned.
 * @param output Raw command output.
 */
export function parsePorcelainZ(output: string): string[] {
  const tokens = output.split('\0');
  const paths: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.length < 4) {
      continue;
    }
    const status = token.slice(0, 2);
    paths.push(token.slice(3));
    if (status.includes('R') || status.includes('C')) {
      const original = tokens[++i];
      if (original) {
        paths.push(original);
      }
    }
  }
  return paths;
}

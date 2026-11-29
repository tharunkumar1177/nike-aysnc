/**
 * Captures a file set as a map from repo-relative path to SHA-256 digest.
 */
import { hashFileIfExists } from './hash';
import type { FileSetMatcher } from './match';
import { toAbsolutePath } from './paths';
import { listFileSet } from './walk';

/** Repo-relative POSIX path mapped to the SHA-256 digest of the file's bytes. */
export type FileSnapshot = ReadonlyMap<string, string>;

/** Number of files hashed at the same time. */
const HASH_CONCURRENCY = 16;

/**
 * Lists and hashes every file in the file set. Files that disappear between listing and hashing
 * are left out.
 * @param root Absolute repo folder.
 * @param matcher File-set matcher.
 */
export async function snapshotFileSet(root: string, matcher: FileSetMatcher): Promise<FileSnapshot> {
  const files = await listFileSet(root, matcher);
  const hashes = await mapWithConcurrency(files, HASH_CONCURRENCY, (relPath) => hashFileIfExists(toAbsolutePath(root, relPath)));
  const snapshot = new Map<string, string>();
  files.forEach((relPath, index) => {
    const hash = hashes[index];
    if (hash !== undefined) {
      snapshot.set(relPath, hash);
    }
  });
  return snapshot;
}

/**
 * Maps items through an async function with at most `limit` calls in flight, preserving order.
 * @param items Inputs.
 * @param limit Maximum concurrent calls.
 * @param fn Async mapping function.
 */
async function mapWithConcurrency<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

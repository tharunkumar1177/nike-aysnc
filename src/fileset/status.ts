/**
 * Classifies every path in two file-set snapshots as modified, only on the left, only on the
 * right, or identical.
 */
import { compareRelPaths } from './paths';
import type { FileSnapshot } from './snapshot';

/** How one path compares between two repos. */
export type PairState = 'modified' | 'leftOnly' | 'rightOnly' | 'identical';

/** Comparison result for one path. */
export interface PairEntry {
  readonly relPath: string;
  readonly state: PairState;
  /** Digest on the left side, absent when the file is missing there. */
  readonly leftHash?: string;
  /** Digest on the right side, absent when the file is missing there. */
  readonly rightHash?: string;
}

/**
 * Compares two snapshots and returns one entry per path in either, sorted by path.
 * @param left Left snapshot.
 * @param right Right snapshot.
 */
export function comparePair(left: FileSnapshot, right: FileSnapshot): PairEntry[] {
  const paths = new Set<string>([...left.keys(), ...right.keys()]);
  return [...paths].sort(compareRelPaths).map((relPath) => {
    const leftHash = left.get(relPath);
    const rightHash = right.get(relPath);
    const state: PairState =
      leftHash === undefined ? 'rightOnly' : rightHash === undefined ? 'leftOnly' : leftHash === rightHash ? 'identical' : 'modified';
    return { relPath, state, leftHash, rightHash };
  });
}

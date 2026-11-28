/**
 * Applies the selected changes of one target plan. Every change re-checks the master and target
 * digests recorded at preview time and is skipped when either file changed since then.
 */
import { promises as fs } from 'node:fs';
import { errorCode, errorMessage, writeFileAtomic } from '../fsutil/atomicWrite';
import { hashBytes, hashFileIfExists } from '../fileset/hash';
import { toAbsolutePath } from '../fileset/paths';
import type { PlannedChange } from './planner';

/** A change that was not applied, with the reason. */
export interface SkippedChange {
  readonly relPath: string;
  readonly reason: string;
}

/** A change that failed, with the error. */
export interface FailedChange {
  readonly relPath: string;
  readonly error: string;
}

/** What happened to each selected change of one target. */
export interface ApplyOutcome {
  readonly written: string[];
  readonly deleted: string[];
  readonly skipped: SkippedChange[];
  readonly failed: FailedChange[];
}

/**
 * Applies the selected changes from the master repo to a target repo, one file at a time.
 * A failed or skipped file never stops the others.
 * @param masterRoot Absolute master repo folder.
 * @param targetRoot Absolute target repo folder.
 * @param changes Planned changes; only selected ones are applied.
 */
export async function applyChanges(masterRoot: string, targetRoot: string, changes: readonly PlannedChange[]): Promise<ApplyOutcome> {
  const outcome: ApplyOutcome = { written: [], deleted: [], skipped: [], failed: [] };
  for (const change of changes) {
    if (!change.selected) {
      continue;
    }
    try {
      const result = await applyOne(masterRoot, targetRoot, change);
      if (result === 'written') {
        outcome.written.push(change.relPath);
      } else if (result === 'deleted') {
        outcome.deleted.push(change.relPath);
      } else {
        outcome.skipped.push({ relPath: change.relPath, reason: result.skipped });
      }
    } catch (error) {
      outcome.failed.push({ relPath: change.relPath, error: errorMessage(error) });
    }
  }
  return outcome;
}

/**
 * Applies one change after verifying both digests.
 * @param masterRoot Absolute master repo folder.
 * @param targetRoot Absolute target repo folder.
 * @param change Planned change.
 */
async function applyOne(
  masterRoot: string,
  targetRoot: string,
  change: PlannedChange
): Promise<'written' | 'deleted' | { skipped: string }> {
  const targetPath = toAbsolutePath(targetRoot, change.relPath);
  const currentTarget = await hashFileIfExists(targetPath);
  if (currentTarget !== change.targetHash) {
    return { skipped: describeDrift('target', change.targetHash, currentTarget) };
  }

  if (change.kind === 'delete') {
    try {
      await fs.rm(targetPath);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return { skipped: 'the target file was removed after the preview' };
      }
      throw error;
    }
    return 'deleted';
  }

  let data: Buffer;
  try {
    data = await fs.readFile(toAbsolutePath(masterRoot, change.relPath));
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return { skipped: 'the master file was removed after the preview' };
    }
    throw error;
  }
  if (hashBytes(data) !== change.masterHash) {
    return { skipped: 'the master file changed after the preview' };
  }
  await writeFileAtomic(targetPath, data);
  return 'written';
}

/**
 * Explains how a file differs from its preview state.
 * @param side Which repo the file is in.
 * @param expected Digest at preview time.
 * @param actual Current digest.
 */
function describeDrift(side: string, expected: string | undefined, actual: string | undefined): string {
  if (expected === undefined) {
    return `the ${side} file was created after the preview`;
  }
  if (actual === undefined) {
    return `the ${side} file was removed after the preview`;
  }
  return `the ${side} file changed after the preview`;
}

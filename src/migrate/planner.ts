/**
 * Plans a migration: for each repo in a workflow other than the master, the files to create,
 * update, or delete so its file set matches the master's.
 */
import type { OperationTimer } from '../diagnostics/timing';
import { createFileSetMatcher } from '../fileset/match';
import { snapshotFileSet, type FileSnapshot } from '../fileset/snapshot';
import { comparePair } from '../fileset/status';
import { errorMessage } from '../fsutil/atomicWrite';
import type { RepoEntry, WorkflowEntry } from '../registry/types';
import { checkUncommitted, runGit, type GitCheck, type GitRunner } from './gitStatus';

/** What a change does to the target file. */
export type ChangeKind = 'create' | 'update' | 'delete';

/** One planned file change in a target repo. */
export interface PlannedChange {
  readonly relPath: string;
  readonly kind: ChangeKind;
  /** Master digest at preview time; absent for deletions. */
  readonly masterHash?: string;
  /** Target digest at preview time; absent for creations. */
  readonly targetHash?: string;
  /** Whether the user wants this change applied. */
  selected: boolean;
}

/** The plan for one target repo. */
export interface TargetPlan {
  readonly repo: RepoEntry;
  readonly changes: PlannedChange[];
  readonly git: GitCheck;
  /** Why the target could not be scanned; such a target has no changes. */
  readonly error?: string;
}

/** A full migration preview for one workflow. */
export interface MigrationPlan {
  readonly workflow: WorkflowEntry;
  readonly master: RepoEntry;
  readonly targets: TargetPlan[];
}

/**
 * Plans the changes that make a target snapshot equal to the master snapshot. Creations and
 * updates start selected; deletions start unselected.
 * @param master Master snapshot.
 * @param target Target snapshot.
 */
export function planChanges(master: FileSnapshot, target: FileSnapshot): PlannedChange[] {
  return comparePair(master, target).flatMap((entry): PlannedChange[] => {
    switch (entry.state) {
      case 'leftOnly':
        return [{ relPath: entry.relPath, kind: 'create', masterHash: entry.leftHash, selected: true }];
      case 'modified':
        return [{ relPath: entry.relPath, kind: 'update', masterHash: entry.leftHash, targetHash: entry.rightHash, selected: true }];
      case 'rightOnly':
        return [{ relPath: entry.relPath, kind: 'delete', targetHash: entry.rightHash, selected: false }];
      case 'identical':
        return [];
    }
  });
}

/**
 * Builds the migration preview for a workflow: snapshots the master and every other member,
 * plans their changes, and checks each target for uncommitted changes in the file set.
 * @param workflow Workflow to migrate.
 * @param members Registered member repos of the workflow, including the master.
 * @param git Git runner.
 * @param timer Operation timer for the git checks; omitted in unit tests.
 * @throws Error when the master is missing or cannot be scanned.
 */
export async function buildMigrationPlan(
  workflow: WorkflowEntry,
  members: readonly RepoEntry[],
  git: GitRunner = runGit,
  timer?: OperationTimer
): Promise<MigrationPlan> {
  const master = members.find((repo) => repo.id === workflow.master);
  if (!master) {
    throw new Error(`The master repo "${workflow.master}" of workflow "${workflow.label}" is not registered.`);
  }
  const matcher = createFileSetMatcher(workflow.include, workflow.exclude);
  const masterSnapshot = await snapshotFileSet(master.path, matcher);
  const targets = await Promise.all(
    members
      .filter((repo) => repo.id !== master.id)
      .map(async (repo): Promise<TargetPlan> => {
        try {
          const check = (): Promise<GitCheck> => checkUncommitted(repo.path, matcher, git);
          const [snapshot, gitCheck] = await Promise.all([
            snapshotFileSet(repo.path, matcher),
            timer ? timer.measure(`git.status ${repo.id}`, check) : check()
          ]);
          return { repo, changes: planChanges(masterSnapshot, snapshot), git: gitCheck };
        } catch (error) {
          return { repo, changes: [], git: { kind: 'unavailable', reason: 'not scanned' }, error: errorMessage(error) };
        }
      })
  );
  return { workflow, master, targets };
}

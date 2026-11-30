<!-- Blueprint for migrating the master's harness files to the other repos in a workflow. -->
# Migration

## Outcome or responsibility

For one workflow, compare the master with every other member repo, show a per-target preview of the files to create, update, or delete, warn about uncommitted changes, and apply the ticked changes safely with a summary.

## Current verified status

**Status:** Implemented

Verified in CI by the `test/unit/migrate-*.test.ts` suites and `test/integration/migrate.test.ts`. Checkbox clicks, the open-change diff, and the uncommitted-changes dialog are not covered by automated tests.

## Architecture dependencies

- [Workflow ownership](../architecture.md#workflow-ownership)
- [Content identity](../architecture.md#content-identity)
- [Atomic writes](../architecture.md#atomic-writes)
- [Error visibility](../architecture.md#error-visibility)

## Local rules and implications

### Workflow ownership

A plan covers exactly the workflow's members other than the master. Because a repo belongs to one workflow, a migration never touches another workflow's files.

### Content identity

Each planned change records the master hash and the target hash seen at preview time. Before each write or delete, apply re-hashes both files and skips the change with a reason if either differs, so nothing is written that the user did not preview.

### Atomic writes

Creates and updates use `writeFileAtomic`. Deletions remove only the file; empty folders stay.

### Error visibility

A target that cannot be scanned shows an error in the preview and gets no changes. Apply processes every ticked change, records each as written, deleted, skipped, or failed, writes the summary to the output channel, and shows a notification. Planning is timed as `migrate.plan <workflow>`, each target's apply as `migrate.apply <repo>`, and each git check as `git.status <repo>`. The checkbox and registry-change listeners are guarded as `migrate.checkboxes` and `migrate.registryChange`.

### Defaults and git check

Creates and updates start ticked; deletions start unticked. Before applying, Async runs `git rev-parse --show-prefix` and `git status --porcelain=v1 -z --untracked-files=all -- .` in each target and filters the result to the workflow's file set. This is equivalent to passing the file paths explicitly but avoids command-line length limits. Targets with uncommitted changes, or that are not git repositories, trigger a modal warning. Programmatic callers can pass `{ confirm: false }`. After applying, the preview is rebuilt.

## Related blueprints

### Required

- [file sets](file-sets.md) — plans are built from snapshots and pair status.

### Impact checks

- [compare view](compare-view.md) — when diff presentation changes, because the preview reuses its diff helpers.

## Relevant implementation and tests

- `src/migrate/planner.ts` — pure change planning and plan building
- `src/migrate/gitStatus.ts` — porcelain parsing and uncommitted-change detection
- `src/migrate/apply.ts` — hash-guarded atomic apply
- `src/migrate/migrateTree.ts` — preview tree with checkboxes
- `src/migrate/migrateController.ts` — plan, apply, clear, open change, summary
- `test/unit/migrate-planner.test.ts`, `test/unit/migrate-git.test.ts`, `test/unit/migrate-apply.test.ts`, `test/integration/migrate.test.ts`

## Acceptance or verification criteria

- [x] The plan lists creates, updates, and deletes per target, with deletions unticked.
- [x] Uncommitted changes in the file set are detected; changes outside it are ignored.
- [x] Apply writes ticked creates and updates, deletes ticked deletions, and skips files whose hash changed since the preview.
- [x] The summary reports written, deleted, skipped, and failed files per target.

## Remaining gaps and unknowns

- Ticked state is kept only in memory for the current preview.
- File permissions are not copied; a new or replaced file gets default permissions.

<!-- Blueprint for the Compare view: pair selection, diffs, and whole-file operations. -->
# Compare View

## Outcome or responsibility

Let the user pick a workflow and two of its repos, see which harness files differ, open each difference in the editor's built-in diff with the right side editable, and copy or delete whole files. This is how edits are collected into the master repo.

## Current verified status

**Status:** Implemented

Verified in CI by `test/integration/compare.test.ts` in VS Code stable on Windows. The interactive pair picker and the confirmation dialogs are not covered by automated tests, and Cursor itself is not tested.

## Architecture dependencies

- [Identifiers](../architecture.md#identifiers)
- [File set membership](../architecture.md#file-set-membership)
- [Atomic writes](../architecture.md#atomic-writes)
- [Error visibility](../architecture.md#error-visibility)

## Local rules and implications

### Identifiers

Workflow items use the context value `asyncWorkflow` or `asyncWorkflow.paired`; file items use `asyncFile.modified`, `asyncFile.leftOnly`, or `asyncFile.rightOnly`. The `view/item/context` menus in `package.json` depend on these values.

### File set membership

The tree hides identical files. The watcher refreshes a workflow only when a changed path is inside its file set, or is a folder that contains one of its walk roots, debounced by 300 ms. It watches only the file sets' walk roots, never a whole repo unless a pattern starts at the repo folder. The exact watcher layout is owned by the [diagnostics](diagnostics.md) blueprint.

### Atomic writes

Copying a whole file uses `writeFileAtomic`. Deleting a file moves it to the trash when possible and deletes it permanently otherwise.

### Error visibility

Overwrites and deletions ask for modal confirmation. Programmatic callers can pass `{ confirm: false }` as the second argument. A snapshot failure, such as a missing repo folder, shows as an error item under the workflow. Each comparison is timed as `compare.snapshot <workflow>`. Watcher events, the debounced flush, and pair-change syncing are guarded as `compare.watcherEvent`, `compare.watcherFlush`, and `compare.watcherSync`.

### Pair selection

Each workflow keeps its own pair for the session. The picker lists the master last for the left side and first for the right side, so the master defaults to the right. A pair is dropped when the registry no longer contains both repos in that workflow. Pairs are not persisted.

### Diffs

`vscode.diff` opens the two real files. A file that exists on one side only is compared with a read-only empty document under the `async-harness-empty` scheme.

## Related blueprints

### Required

- [file sets](file-sets.md) — the view is a presentation of pair status.

### Impact checks

- [migration](migration.md) — when `emptyDocument.ts` or `diff.ts` change, because migration reuses them.
- [diagnostics](diagnostics.md) — when the watcher or its refresh rules change.

## Relevant implementation and tests

- `src/compare/compareModel.ts` — pairs, entry cache, change events
- `src/compare/compareTree.ts` — tree nodes and provider
- `src/compare/compareCommands.ts` — pair picker, swap, diff, copy, delete, refresh
- `src/compare/compareWatcher.ts` — file watchers and debounced refresh
- `src/compare/watchSpecs.ts` — which folders and globs are watched
- `src/compare/emptyDocument.ts` — empty-document content provider
- `src/compare/diff.ts` — diff opening shared with migration
- `test/integration/compare.test.ts`

## Acceptance or verification criteria

- [x] Selecting a pair lists modified and one-sided files and hides identical and excluded files.
- [x] Opening a file shows a diff of the two real files; a one-sided file diffs against the empty document.
- [x] Swap flips sides; copy and delete update disk and the tree.
- [x] Changes on disk refresh the tree.

## Remaining gaps and unknowns

- Unverified: whether the per-block copy arrows in Cursor's diff editor behave as in VS Code for two `file:` URIs. This needs a manual check in Cursor.
- If an open editor has unsaved changes to a file that a copy overwrites, the editor reports a conflict on save.

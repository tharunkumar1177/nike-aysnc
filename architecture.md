<!-- Shared architecture contracts for the Async extension. Responsibility details live in blueprints/. -->
# Async Architecture

## Purpose and authority

This document defines the contracts that two or more Async responsibilities share. Inspected code and tests are authoritative for current behavior; when this prose and the code disagree, the code wins until this document is corrected. Responsibility-local rules live in the blueprints listed in [the blueprint manifest](blueprints/README.md).

## System boundaries

Async is a Cursor and VS Code extension that runs in the editor's extension host as a single process. It has no helper process, server, or network access.

- **Inside the system:** the per-user registry file, file-set scanning of registered repo folders, the Compare and Migration tree views, and writes into registered repo folders.
- **External actors:** the user; the editor (diff editor, tree views, file watchers, dialogs); `git` on the `PATH`, used read-only to detect uncommitted changes.
- **Out of scope:** committing, pushing, or otherwise changing git state; merging blocks automatically; storing any state between Compare, Collect, and Migrate other than the registry and the repos' working trees.

## Component model

![Component flow](assets/diagrams/component-flow.svg)

| Component | Folder | Editor API | Owns |
|---|---|---|---|
| Registry | `src/registry/` | Commands and watcher only (`registryService.ts`, `commands.ts`) | Registry location, format, validation, saving |
| File sets | `src/fileset/` | None | Pattern matching, walking, hashing, pair status |
| Compare | `src/compare/` | Yes | Pair selection, compare tree, diffs, whole-file copy and delete |
| Migration | `src/migrate/` | Preview tree and commands only (`migrateTree.ts`, `migrateController.ts`) | Planning, git checks, guarded apply |
| Shared file utilities | `src/fsutil/` | None | Atomic writes, error helpers |
| Shared UI helpers | `src/ui/` | Yes | Command registration with error reporting, confirmation options, workflow picker |
| Diagnostics | `src/diagnostics/` | Service only (`diagnosticsService.ts`) | Guarded callbacks, operation timing, stall monitor, diagnostics report |
| Activation | `src/extension.ts`, `src/api.ts`, `src/constants.ts` | Yes | Wiring, identifiers, the test-facing API |

### Dependency direction

- `fsutil` depends on nothing in Async. `diagnostics` (except `diagnosticsService.ts`) depends on nothing in Async. `fileset` depends only on `fsutil`. `registry` depends on `fsutil`, `fileset` path helpers, and `diagnostics`.
- `ui` depends on `registry` and `fsutil`. `compare` and `migrate` depend on `registry`, `fileset`, `fsutil`, `ui`, and `diagnostics`. `migrate` may reuse the empty-document and diff helpers from `compare`; `compare` never imports `migrate`. `diagnosticsService.ts` reads state from `registry` and `compare` and is wired up only in `extension.ts`.
- Modules that do not import `vscode` stay free of it so Vitest can test them directly: `fsutil/*`, `fileset/*`, `diagnostics/{logger,guard,timing,stallMonitor,report}.ts`, `compare/watchSpecs.ts`, `registry/{types,paths,validate,mutate,store}.ts`, and `migrate/{planner,gitStatus,apply}.ts`.

## Shared contracts

### Identifiers

The display name is "Async". The package name, publisher, command ids, view ids, view container id, and URI scheme all use the `async-harness` prefix, as listed in `src/constants.ts` and `package.json`. Tree item context values use the `asyncWorkflow` and `asyncFile.<state>` prefixes.

### Registry location and format

- One file per user, outside every repo: `%APPDATA%\Async\registry.json` on Windows; elsewhere `$XDG_CONFIG_HOME/async/registry.json` when that variable is an absolute path, else `~/.config/async/registry.json`. Cursor and VS Code share the file.
- The format is versioned JSON with `version` (always `1`), `repos` (`id`, `label`, `path`), and `workflows` (`id`, `label`, `include`, `exclude`, `repos`, `master`). `schemas/registry.schema.json` describes it for hand editing; `src/registry/validate.ts` enforces it. A missing file means an empty registry.
- Every save validates first and then uses an [atomic write](#atomic-writes). A registry that fails validation or names a missing folder is reported as a list of errors, and no workflow is usable until it is fixed.

### Workflow ownership

- Repo ids and workflow ids are unique. Repo paths are absolute, distinct, and never nested inside one another (compared case-insensitively on Windows).
- A repo belongs to at most one workflow, and a workflow's `master` is one of its `repos`.
- A workflow owns its repos' whole file set. Combined with the path rules, two workflows can never write the same file.

### File set membership

- A file set is the set of regular files in one repo folder whose [repo-relative path](#repo-relative-paths) matches at least one `include` pattern and no `exclude` pattern, using `picomatch` with `dot: true` and POSIX semantics.
- Patterns use `/`, are relative, and contain no `..` segment, backslash, or leading `!`.
- Walking never descends into `.git` or `node_modules` directories unless a non-glob include pattern names a file inside them, never follows directory symlinks, and never lists files ending in `.async-tmp`.
- Files outside the file set are never listed, compared, or written.

### Repo-relative paths

A file is identified by its path relative to the repo folder, written with `/` separators and no `.` or `..` segments (`src/fileset/paths.ts`). Every conversion to an absolute path rejects a path that could escape the repo folder.

### Content identity

Two files are identical exactly when the SHA-256 digests of their raw bytes match. No line-ending or encoding normalization takes place, so CRLF and LF versions of a file differ.

### Atomic writes

Every file Async writes, including the registry, goes to a sibling temporary file ending in `.async-tmp`, which is then renamed over the destination (`src/fsutil/atomicWrite.ts`). Transient Windows lock errors retry with backoff; on failure the temporary file is removed.

### Error visibility

Command failures surface as an editor error message and are logged to the "Async" output channel. Registry problems appear as error items in the Compare view. Batch operations such as migration never stop at the first failed file; they report each file as written, deleted, skipped, or failed.

Callbacks that the editor or a timer invokes outside a command (file watcher events, debounced refreshes, checkbox and registry change listeners) are wrapped with `guard` from `src/diagnostics/guard.ts`. A failure is logged to the "Async" channel as `<operation> failed: <stack>` and swallowed, so it never reaches the extension host as an unattributed exception.

Long-running operations (registry reload, compare snapshot, migration plan and apply, git status) run through the shared `OperationTimer` (`src/diagnostics/timing.ts`). Each duration is logged at Trace level; an operation over 1000 ms is logged as a warning at every level. The "Async" log level, set with **Developer: Set Log Level**, is the only diagnostics switch: at Trace or Debug the event-loop stall monitor runs, and at Info and above it is off. See the [diagnostics blueprint](blueprints/diagnostics.md).

## Cross-cutting flows

1. **Compare:** the registry provides a workflow; the file-set component snapshots two repos; Compare shows the non-identical entries and opens the editor diff.
2. **Collect:** the user accepts blocks or copies whole files into the master's working tree. Git tracks the result; Async stores nothing.
3. **Migrate:** Migration snapshots the master and every other member, plans creates, updates, and deletes, checks git status, and applies the ticked changes with a per-file hash guard.

## Verification boundaries

- **Unit tests** (`test/unit/`, Vitest) cover every module that does not import `vscode`: validation, paths, store, matching, walking, hashing, pair status, planning, git status parsing, guarded apply, guarded callbacks, operation timing, stall detection, the diagnostics report, and watch specs.
- **Integration tests** (`test/integration/`, Mocha inside `@vscode/test-electron`) cover the commands end to end on temporary git repos: registry open and add commands, pair selection, diff opening, copy, delete, swap, watcher refresh, migration preview, apply, the hash guard, and the diagnostics command.
- **CI** (`.github/workflows/ci.yml`) is the only build authority. It runs lint, type-check, unit tests, the bundle, integration tests, and VSIX packaging on Windows.

## Blueprints

See [the blueprint manifest](blueprints/README.md).

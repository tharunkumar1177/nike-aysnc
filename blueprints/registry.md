<!-- Blueprint for the per-user registry of repos and workflows. -->
# Registry

## Outcome or responsibility

Keep the single per-user list of repos and workflows: find it, load and validate it, save it safely, watch it for hand edits, and offer commands to add a repo, add a workflow, and open the file.

## Current verified status

**Status:** Implemented

Verified in CI by the unit tests for location, validation, mutation, and the store, and by `test/integration/registry.test.ts` for the open, add-repo, and add-workflow commands. The interactive prompts (folder picker, input boxes, quick picks) are not covered by automated tests.

## Architecture dependencies

- [Registry location and format](../architecture.md#registry-location-and-format)
- [Workflow ownership](../architecture.md#workflow-ownership)
- [Atomic writes](../architecture.md#atomic-writes)
- [Error visibility](../architecture.md#error-visibility)

## Local rules and implications

### Registry location and format

`registryFilePath` takes the environment, platform, and home folder as arguments so tests can check every branch. The service creates the registry folder at activation so it can watch it, but it creates the file only when the user opens the registry or adds an entry. Unknown keys other than `$schema` are errors, which catches typos such as `includes`.

### Workflow ownership

`validateRegistry` enforces every ownership rule, and `RegistryStore.save` refuses to write a registry that fails it. The add-workflow command offers only repos that are not yet in a workflow. Moving a repo between workflows is a hand edit.

### Atomic writes

The store writes with `writeFileAtomic` and serializes with two-space indentation and a trailing newline.

### Error visibility

Load returns a list of errors instead of throwing. The Compare view shows them as items, and commands that need a valid registry fail with the first error and offer to open the file. Every reload is timed as `registry.reload`, and the registry file watcher's callback is guarded as `registry.watch`.

## Related blueprints

### Required

None

### Impact checks

- [file sets](file-sets.md) — when pattern validation rules change, because file sets assume validated patterns.
- [compare view](compare-view.md) — when the registry shape or change event changes.
- [migration](migration.md) — when the registry shape or change event changes.

## Relevant implementation and tests

- `src/registry/types.ts` — registry types and the empty registry
- `src/registry/paths.ts` — per-user registry location
- `src/registry/validate.ts` — structural and ownership validation, pattern and id checks
- `src/registry/mutate.ts` — pure add operations and id suggestions
- `src/registry/store.ts` — load, folder checks, atomic save
- `src/registry/registryService.ts` — editor-side state, file watcher, change event
- `src/registry/commands.ts` — open registry, add repo, add workflow
- `schemas/registry.schema.json` — JSON Schema contributed through `jsonValidation`
- `test/unit/registry-validate.test.ts`, `test/unit/registry-store.test.ts`, `test/unit/registry-paths.test.ts`, `test/unit/registry-mutate.test.ts`
- `test/integration/registry.test.ts` — open registry, add repo, add workflow, and rejection of invalid changes

## Acceptance or verification criteria

- [x] The path resolves to `%APPDATA%\Async\registry.json` on Windows and to the XDG or `~/.config` location elsewhere.
- [x] A missing file loads as an empty registry; invalid JSON, invalid structure, and missing folders load as errors.
- [x] Duplicate ids, a master outside its workflow, a repo in two workflows, duplicate or nested paths, and bad patterns are rejected.
- [x] Saving replaces the file atomically and never writes an invalid registry.
- [x] Add Repo and Add Workflow work with programmatic arguments and reject changes that break a rule.

## Remaining gaps and unknowns

- The interactive prompts of Add Repo and Add Workflow are verified only by manual use.
- No command removes a repo or workflow or moves a repo between workflows; these are hand edits.
- The JSON Schema cannot express cross-reference rules (master membership, one workflow per repo); only the validator enforces them.

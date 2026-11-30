<!-- Blueprint manifest: the single routing index from task intent to the documents and code to load. -->
# Blueprint Manifest

## Loading protocol

1. Match the task by intent and by the synonyms in the router.
2. Load one primary blueprint and only the architecture headings it links.
3. Inspect the listed implementation and tests.
4. Load an impact-check blueprint only when its stated trigger applies.
5. For a shared-contract or ambiguous change, load the complete [architecture](../architecture.md) and every entry below that links the affected heading.
6. Do not load unrelated blueprints.

## Router

| Concepts and synonyms | Responsibility type | Primary blueprint | Required architecture contracts | Required blueprints | Impact checks | Principal implementation and tests |
|---|---|---|---|---|---|---|
| registry, location index, registry.json, repo list, workflow definition, add repo, add workflow, schema, master repo | Domain | [registry](registry.md) | [Registry location and format](../architecture.md#registry-location-and-format), [Workflow ownership](../architecture.md#workflow-ownership), [Atomic writes](../architecture.md#atomic-writes), [Error visibility](../architecture.md#error-visibility) | None | [file sets](file-sets.md) when pattern rules change; [compare view](compare-view.md) and [migration](migration.md) when the registry shape or reload behavior changes | `src/registry/`, `schemas/registry.schema.json`; `test/unit/registry-*.test.ts`, `test/integration/registry.test.ts` |
| file set, include, exclude, glob, walk, scan, hash, SHA-256, pair status, modified, only on one side | Component | [file sets](file-sets.md) | [File set membership](../architecture.md#file-set-membership), [Repo-relative paths](../architecture.md#repo-relative-paths), [Content identity](../architecture.md#content-identity) | None | [compare view](compare-view.md) and [migration](migration.md) when snapshot or status shapes change | `src/fileset/`; `test/unit/fileset-*.test.ts` |
| compare, diff, side by side, pair picker, swap, copy file, delete file, empty document, watcher, refresh, collect into master | Workflow | [compare view](compare-view.md) | [Identifiers](../architecture.md#identifiers), [File set membership](../architecture.md#file-set-membership), [Atomic writes](../architecture.md#atomic-writes), [Error visibility](../architecture.md#error-visibility) | [file sets](file-sets.md) | [migration](migration.md) when the empty-document or diff helpers change; [diagnostics](diagnostics.md) when the watcher or refresh rules change | `src/compare/`; `test/integration/compare.test.ts` |
| migrate, migration, preview, plan, apply, checkbox, git dirty, uncommitted, hash guard, summary, push to targets | Workflow | [migration](migration.md) | [Workflow ownership](../architecture.md#workflow-ownership), [Content identity](../architecture.md#content-identity), [Atomic writes](../architecture.md#atomic-writes), [Error visibility](../architecture.md#error-visibility) | [file sets](file-sets.md) | [compare view](compare-view.md) when diff presentation changes | `src/migrate/`; `test/unit/migrate-*.test.ts`, `test/integration/migrate.test.ts` |
| diagnostics, logging, log level, trace, crash, freeze, hang, unresponsive extension host, slow, stall, event loop, timing, performance, watcher scope, show diagnostics | Component | [diagnostics](diagnostics.md) | [Error visibility](../architecture.md#error-visibility), [File set membership](../architecture.md#file-set-membership) | None | [compare view](compare-view.md) when the watcher scope or refresh rules change; [migration](migration.md) when operation labels or plan and apply timing change | `src/diagnostics/`, `src/compare/watchSpecs.ts`, `src/compare/compareWatcher.ts`; `test/unit/diagnostics.test.ts`, `test/integration/diagnostics.test.ts` |
| build, CI, GitHub Actions, lint, type-check, package, VSIX, esbuild, test runner, all_os | Integration | [build and CI](build-and-ci.md) | [Identifiers](../architecture.md#identifiers), [Verification boundaries](../architecture.md#verification-boundaries) | None | Every blueprint when a test level is added or removed | `.github/workflows/ci.yml`, `package.json`, `esbuild.mjs`, `tsconfig*.json`, `vitest.config.mts`, `test/integration/runTest.ts` |

## Status vocabulary

- `Implemented`: verified in current code and tests.
- `Partial`: some acceptance criteria are verified; the gaps are named.
- `Planned`: required behavior is not verified in code.
- `Unknown`: evidence is insufficient; inspect before changing.
- `Deprecated`: retained only for migration or compatibility.
- `Superseded`: replaced by another blueprint.

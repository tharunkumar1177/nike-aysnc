<!-- Blueprint for the build, test, and packaging pipeline. -->
# Build and CI

## Outcome or responsibility

Produce a verified VSIX from every work-branch push using GitHub Actions on Windows, which is the only build authority. Nothing is built or tested locally.

## Current verified status

**Status:** Implemented

A work-branch push ran every step green on `windows-latest` and uploaded the VSIX artifact. The manual `all_os` run on `main` has not been exercised.

## Architecture dependencies

- [Identifiers](../architecture.md#identifiers)
- [Verification boundaries](../architecture.md#verification-boundaries)

## Local rules and implications

### Identifiers

`package.json` declares the `async-harness` name and publisher, so the extension id is `async-harness.async-harness`. The integration tests look the extension up by this id.

### Verification boundaries

The pipeline order is install, lint, type-check, unit tests, bundle, compile integration tests, integration tests, package, and upload. Integration tests need the bundle, so they run after it.

### Triggers and platforms

- Pushes to any branch except `main` run on `windows-latest` only.
- A manual `workflow_dispatch` on `main` with `all_os` adds `ubuntu-latest` (under `xvfb-run`) and `macos-latest`. No other trigger runs on `main`, and there is no `pull_request` trigger.
- Only the Windows job packages and uploads the VSIX artifact.

### Toolchain

- esbuild bundles `src/extension.ts` with `picomatch` into `dist/extension.js`, so `vsce package --no-dependencies` is used.
- `tsconfig.json` type-checks everything with `module: preserve` and never emits; `tsconfig.integration.json` emits CommonJS for the integration suite into `out/`.
- `@types/vscode` is pinned to the `engines.vscode` minimum (1.90) because `vsce` rejects newer types.
- `vsce` runs with `--skip-license` and `--allow-missing-repository` because the package is private.
- Dependencies are installed with `npm install`; there is no lockfile because nothing runs locally to produce one.
- The integration runner sets `APPDATA` and `XDG_CONFIG_HOME` to a temporary folder so tests never touch a real registry.

## Related blueprints

### Required

None

### Impact checks

- Every blueprint — when a test level is added or removed, update its relevant tests list.

## Relevant implementation and tests

- `.github/workflows/ci.yml` — pipeline
- `package.json` — scripts, contributions, dependencies
- `esbuild.mjs` — bundle
- `tsconfig.json`, `tsconfig.integration.json` — type-check and integration emit
- `vitest.config.mts` — unit test discovery
- `eslint.config.mjs` — lint rules
- `.vscodeignore` — VSIX contents
- `test/integration/runTest.ts`, `test/integration/index.ts` — integration launcher and Mocha runner

## Acceptance or verification criteria

- [x] A work-branch push runs every step on Windows and uploads `async-harness.vsix`.
- [x] No job runs on pushes to `main` (`branches-ignore: main` in `.github/workflows/ci.yml`).

## Remaining gaps and unknowns

- The macOS and Linux jobs of a manual `all_os` run have not run yet.
- Without a lockfile, dependency versions can drift within their semver ranges between runs.

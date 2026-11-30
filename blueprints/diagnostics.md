<!-- Blueprint for runtime diagnostics: guarded callbacks, operation timing, stall detection, and the diagnostics report. -->
# Diagnostics

## Outcome or responsibility

When the IDE becomes slow, freezes, or crashes while Async is installed, Async's own log must show whether Async was doing anything at the time, what it was doing, and how long it took. Diagnostics must cost close to nothing until the user raises the Async log level.

## Current verified status

**Status:** Implemented

Verified in CI by `test/unit/diagnostics.test.ts` and `test/integration/diagnostics.test.ts` in VS Code stable on Windows, with the existing watcher refresh test in `test/integration/compare.test.ts` passing on the narrowed watchers. Cursor itself is not tested.

## Architecture dependencies

- [Error visibility](../architecture.md#error-visibility) — this blueprint owns the guard, the operation timer, and the stall monitor that the contract names. Every component that registers a watcher, timer, or listener outside a command must wrap it with `guard`.
- [File set membership](../architecture.md#file-set-membership) — the Compare watcher watches only the walk roots of the file sets, so file events outside every file set never reach the extension host.

## Local rules and implications

### Switch

There is no Async setting. `DiagnosticsService` follows `LogOutputChannel.logLevel` and `onDidChangeLogLevel`. The stall monitor runs only at `Trace` or `Debug`. Duration lines are trace-level messages, so the editor drops them at higher levels.

### Operation timer

- `OperationTimer.measure(label, fn)` works for synchronous and promise-returning functions and passes results and failures through unchanged.
- The timer keeps the last 50 finished operations, the slowest one, and the operations still running.
- Operation labels are `registry.reload`, `compare.snapshot <workflow>`, `compare.watcherFlush`, `migrate.plan <workflow>`, `migrate.apply <repo>`, and `git.status <repo>`.

### Stall monitor

- Uses `perf_hooks.monitorEventLoopDelay` with a 20 ms resolution and checks every 5 s on an `unref`'d interval.
- A worst delay of 250 ms or more in a window logs `Extension host event loop blocked for N ms; ...`. The message names every Async operation that was running at any moment in that window, or says no Async operation was running. A stall caused by another extension still shows up; the operation list is what tells the two cases apart.

### Watcher scope

`src/compare/watchSpecs.ts` turns each repo's merged walk roots into watchers:

- A folder root gets a recursive `**/*` watcher on the folder and a non-recursive watcher on its parent that matches the folder name.
- A file root gets a non-recursive watcher on its folder that matches the file name.
- Only a root at the repo folder itself, from a pattern such as `**/*.mdc`, watches the whole repo.

When an event reports a watched base folder itself (created or deleted), the watchers anchored there are recreated, so a watcher started before its folder existed attaches to it.

### Report

`Async: Show Diagnostics` (`async-harness.diagnostics.show`) writes `formatReport` output to the Async log and shows the log. It then offers to open the session's log folder (`context.logUri`). The report contains the versions, the registry summary and problems, the watchers, file-event and refresh counts, the running, recent, and slowest operations, the stall count and worst stall, and extension host memory. `AsyncHarnessApi.getDiagnostics()` returns the same report without logging it.

## Related blueprints

### Required

None

### Impact checks

- [compare view](compare-view.md) — when the watcher scope or its refresh rules change.
- [migration](migration.md) — when operation labels or the timing of plan and apply change.

## Relevant implementation and tests

- `src/diagnostics/logger.ts` — minimal logger interface and error formatting
- `src/diagnostics/guard.ts` — guarded callbacks
- `src/diagnostics/timing.ts` — operation timer
- `src/diagnostics/stallMonitor.ts` — event-loop stall detection
- `src/diagnostics/report.ts` — report shape and text
- `src/diagnostics/diagnosticsService.ts` — log-level switch, report collection, command
- `src/compare/watchSpecs.ts`, `src/compare/compareWatcher.ts` — watcher scope and event counts
- `test/unit/diagnostics.test.ts`, `test/integration/diagnostics.test.ts`

## Acceptance or verification criteria

- [x] A throwing or rejecting guarded callback is logged with its label and does not propagate.
- [x] Timed operations record durations, failures, a bounded history, and running operations; slow ones log a warning.
- [x] A forced event-loop block is reported with the operation that was running; a quiet loop and a disabled monitor report nothing.
- [x] The Compare watcher watches `.cursor` and `AGENTS.md` roots and never the whole repo for those patterns.
- [x] A file-set root folder created after pairing refreshes the comparison, and files added inside it refresh it again.
- [x] The diagnostics command returns a report listing the registry, the watchers, and timed operations.

## Remaining gaps and unknowns

- Switching the log level to Trace and seeing the stall monitor start is not covered by automated tests, because the level can only be changed from the editor UI.
- If the user moves an ancestor of a folder root (for example `.cursor` when the root is `.cursor/rules`) to the recycle bin in one operation, no watcher may report it. **Refresh Compare** recovers.
- Cursor's extension host may report an "unresponsive" state caused by Cursor's own extensions; the stall monitor's operation list is the evidence for or against Async.

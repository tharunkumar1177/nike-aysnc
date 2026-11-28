<!-- Blueprint for file-set matching, walking, hashing, and pair status. -->
# File Sets

## Outcome or responsibility

Turn a workflow's include and exclude patterns into the exact list of files in a repo folder, hash them, and classify every path in a pair of repos as modified, only on the left, only on the right, or identical. This code is pure Node with no editor API.

## Current verified status

**Status:** Implemented

Verified in CI by the `test/unit/fileset-*.test.ts` suites, and indirectly by the Compare and Migration integration tests.

## Architecture dependencies

- [File set membership](../architecture.md#file-set-membership)
- [Repo-relative paths](../architecture.md#repo-relative-paths)
- [Content identity](../architecture.md#content-identity)

## Local rules and implications

### File set membership

`createFileSetMatcher` also returns walk roots: for each glob pattern, the static base folder that `picomatch.scan` reports; for each plain pattern, the file itself. Only those roots are walked, so `.cursor/**` never reads the rest of the repo. Roots inside another directory root are dropped. A missing root folder is not an error; a missing repo folder is.

### Repo-relative paths

Listings are sorted by code unit so they match across platforms.

### Content identity

`snapshotFileSet` hashes up to 16 files at a time. A file that disappears between listing and hashing is left out instead of failing the snapshot.

## Related blueprints

### Required

None

### Impact checks

- [compare view](compare-view.md) — when the snapshot, pair entry, or matcher shapes change.
- [migration](migration.md) — when the snapshot or pair entry shapes change.

## Relevant implementation and tests

- `src/fileset/match.ts` — matcher and walk roots
- `src/fileset/walk.ts` — directory walk
- `src/fileset/hash.ts` — SHA-256 hashing
- `src/fileset/snapshot.ts` — path-to-hash snapshot
- `src/fileset/status.ts` — pair comparison
- `src/fileset/paths.ts` — relative and absolute path conversion
- `test/unit/fileset-match.test.ts`, `test/unit/fileset-walk.test.ts`, `test/unit/fileset-status.test.ts`, `test/unit/fileset-paths.test.ts`

## Acceptance or verification criteria

- [x] Include and exclude patterns select dot files, honor excludes, and ignore `.git`, `node_modules`, and `.async-tmp` files.
- [x] Only the static bases of include patterns are walked.
- [x] Hashes are SHA-256 of raw bytes.
- [x] Pair status reports modified, left-only, right-only, and identical entries in sorted order.
- [x] Path conversion rejects escaping paths.

## Remaining gaps and unknowns

- File symlinks are skipped along with directory symlinks; if a harness relies on symlinked files they are not compared.
- Very large include roots (for example `**`) walk the whole repo apart from the skipped folders.

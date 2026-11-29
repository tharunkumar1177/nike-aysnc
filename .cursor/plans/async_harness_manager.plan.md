---
name: Async harness manager
overview: Build "Async", a Cursor/VS Code extension in a new repository. It compares the agent harness files of two repos at a time for each workflow using the editor's built-in diff, gathers the accepted edits into the workflow's master repo, and then migrates the master's files to every other repo in that workflow. Nothing is stored in between.
todos:
  - id: scaffold
    content: "Create the new repo: TypeScript extension scaffold (esbuild, ESLint, Vitest), AGENTS.md, Windows-only CI that packages a VSIX, plus architecture.md and blueprints"
    status: pending
  - id: registry
    content: "Registry: JSON Schema, load, validate (including one workflow per repo), and atomic save at the per-user path, plus commands to add a repo or workflow and open the registry"
    status: pending
  - id: fileset
    content: "File sets: include and exclude matching, directory walk, SHA-256 hashing, and pair status, with unit tests"
    status: pending
  - id: compare
    content: "Compare view: workflow tree, two-repo picker, open vscode.diff, empty-document provider, swap, copy and delete whole files, watcher refresh"
    status: pending
  - id: migrate
    content: "Migration: planner, per-target preview with checkboxes (deletions unticked), git dirty warning, hash-checked atomic writes, summary"
    status: pending
  - id: integration
    content: Integration tests with @vscode/test-electron covering compare and migration on temporary git repos
    status: pending
isProject: false
---

# Async: a cross-repo manager for agent harness files

## Why an editor extension

The editor's built-in side-by-side diff already shows changed blocks with a gutter arrow that copies a block from the left side to the right. The extension API also provides file system access, tree views, checkboxes, and commands. That leaves one process with no helper registration, no message size limits, and no protocol to maintain. Async adds workflows, pair selection, file-set filtering, and migration on top.

```mermaid
flowchart LR
  Registry["registry.json (per user)"] --> Scan[ScanWorkflowFileSets]
  Scan --> Compare["Compare: any two repos"]
  Compare -->|"accept blocks"| Master[MasterRepoWorkingTree]
  Master --> Preview["Migration preview per target"]
  Preview -->|"ticked changes, guarded writes"| Targets[OtherWorkflowRepos]
```

## The location index

- One file per user, outside every repo: `%APPDATA%\Async\registry.json` on Windows (`~/.config/async/registry.json` elsewhere). It is shared by Cursor and VS Code and can be edited by hand. It is written to a temporary file and renamed into place.
- The extension contributes a JSON Schema through `jsonValidation`, so editing the file by hand gets completion and validation.
- Format (versioned):

```json
{
  "version": 1,
  "repos": [
    { "id": "alpha", "label": "Alpha app", "path": "C:\\work\\alpha" },
    { "id": "beta", "label": "Beta site", "path": "D:\\src\\beta" }
  ],
  "workflows": [
    {
      "id": "agent-orchestration",
      "label": "Agent orchestration",
      "include": [".cursor/**", "AGENTS.md"],
      "exclude": [".cursor/plans/**"],
      "repos": ["alpha", "beta"],
      "master": "alpha"
    }
  ]
}
```

- Validation rules: ids are unique; `master` is one of the workflow's `repos`; paths are absolute folders; each repo belongs to at most one workflow. Each workflow owns that repo's whole harness (its include patterns minus its excludes), so two workflows can never write the same file. To move a repo to another workflow, remove it from the first workflow and add it to the second.
- Excluded files are never listed, compared, or written, so project-specific files such as plans never mix.

## Main flows

1. **Compare.** Select a workflow, then choose two of its repos (the master defaults to the right side). The tree lists each file in the file set as modified, only on the left, or only on the right; identical files are hidden. Clicking a file opens `vscode.diff` on the two real files, and the right side is editable with the per-block copy arrows. Commands: swap sides, copy a whole file across, delete a file from one side. Files that exist on only one side are compared against a read-only empty document. File watchers refresh the tree.
2. **Collect into master.** You run Compare as many times as needed against different repos. Edits land directly in the master's working tree, which git tracks.
3. **Migrate.** For a workflow, compare the master with every other member repo and build a preview tree for each target: files to create, update, or delete. Creates and updates are ticked by default; deletions start unticked. Clicking an entry opens its diff. Before applying, Async warns when a target has uncommitted changes in the workflow's files (`git status --porcelain -- <paths>`), so git stays the undo. Each write re-checks the SHA-256 of the target file against the preview and skips the file if it changed. Files are written to a temporary file and renamed into place. A summary reports what was written, skipped, and failed for each target.

## Repository layout (new repo)

- `src/extension.ts`: activation and command registration
- `src/registry/`: schema, loading, validation, atomic saving, and commands to add a repo or workflow (folder picker and quick picks)
- `src/fileset/`: include and exclude matching (`picomatch`), directory walking, and hashing. Pure Node code with no editor APIs, so unit tests can cover it.
- `src/compare/`: tree provider, empty-document content provider, and file commands
- `src/migrate/`: migration planner (pure), preview tree with checkboxes, git status check, and guarded apply
- `schemas/registry.schema.json`, `package.json` contributions (activity bar view, commands, `jsonValidation`)
- `AGENTS.md`, `architecture.md`, `blueprints/` (created with the blueprints skill), with diagrams in `assets/diagrams/`
- `.github/workflows/ci.yml`: Windows only, on pushes to work branches. Runs lint, type-check, Vitest unit tests, `@vscode/test-electron` integration tests, and `vsce package`, and uploads the VSIX as an artifact. macOS and Linux run only in a manual `all_os` run on `main`.

## Risks to check early

- The built-in diff editor behaves differently in Cursor; the first slice confirms that the per-block copy arrows work between two file URIs.
- "Async" is a common programming term, so it is the display name only. The package and command ids use `async-harness` to avoid clashes.

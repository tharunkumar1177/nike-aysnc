# Async

Async is a Cursor and VS Code extension that keeps agent harness files (for example `.cursor/**` and `AGENTS.md`) aligned across repos. For each workflow it lets you:

1. **Compare** any two member repos in the editor's built-in diff, and copy changed blocks or whole files between them.
2. **Collect** the edits you accept into the workflow's master repo, which git tracks.
3. **Migrate** the master's files to every other repo in the workflow, after a per-target preview.

Async stores nothing between these steps. The only state is a per-user registry file that lists repos and workflows.

## The registry

The registry lives outside every repo:

- Windows: `%APPDATA%\Async\registry.json`
- Other systems: `$XDG_CONFIG_HOME/async/registry.json`, or `~/.config/async/registry.json`

Cursor and VS Code share it. Run **Async: Open Registry** to edit it by hand with completion and validation, or use **Async: Add Repo** and **Async: Add Workflow**.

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

Rules:

- Repo and workflow ids are unique. Repo folders are absolute, distinct, and not nested inside each other.
- `master` is one of the workflow's `repos`.
- Each repo belongs to at most one workflow, so two workflows never write the same file. To move a repo, remove it from one workflow and add it to the other.
- Patterns use forward slashes and are relative to the repo folder. Excluded files are never listed, compared, or written.

## Compare

Open the **Async** view in the activity bar. Each workflow has a **Choose Repos to Compare** action; the master defaults to the right side. The tree lists files that are modified or exist on only one side. Click a file to open the diff: the right side is editable, and the gutter arrows copy a block across. Context actions copy a whole file across or delete it from one side. The tree refreshes when files change on disk.

## Migrate

Run **Preview Migration** on a workflow. The **Migration** view lists, for each target repo, the files to create, update, or delete. Creates and updates start ticked; deletions start unticked. Click an entry to see its diff.

**Apply Migration** warns when a target has uncommitted changes in the workflow's files, so git stays your undo. Each write re-checks the target file's SHA-256 against the preview and skips the file if it changed. Files are written to a temporary file and renamed into place. A summary reports what was written, deleted, skipped, and failed for each target.

## Reporting a freeze or crash

Async logs to the **Async** output channel. At the default Info level it records only errors, migration summaries, and operations that take longer than a second, so it costs almost nothing.

1. Run **Developer: Set Log Level...**, choose **Async**, then **Trace**. Async now logs every operation's duration and checks the extension host for event-loop stalls every 5 seconds. A stall of 250 ms or more is logged with the Async operations that were running, or "no Async operation was running".
2. Reproduce the freeze.
3. Run **Async: Show Diagnostics**. It writes a report to the Async log: watched folders, file-event counts, recent and slowest operations, the worst stall, and memory. Choose **Open Log Folder** and attach `Async.log`.
4. Set the level back to **Info**.

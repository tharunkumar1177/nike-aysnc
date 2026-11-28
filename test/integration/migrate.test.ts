/**
 * Integration tests for migration on temporary git repos: preview, git checks, apply, and the
 * hash guard.
 */
import assert from 'node:assert/strict';
import * as path from 'node:path';
import type { AsyncHarnessApi } from '../../src/api';
import type { MigrationSummary } from '../../src/migrate/migrateController';
import type { MigrationPlan } from '../../src/migrate/planner';
import * as vscode from 'vscode';
import { commitAll, createRepo, getApi, git, makeTempDir, readFile, writeFiles, writeRegistry } from './helpers';

describe('Migration', () => {
  let api: AsyncHarnessApi;
  let main: string;
  let first: string;
  let second: string;

  /**
   * Runs the preview command for the test workflow.
   */
  async function preview(): Promise<MigrationPlan> {
    const plan = await vscode.commands.executeCommand<MigrationPlan | undefined>('async-harness.migrate.plan', 'sync');
    assert.ok(plan, 'The preview command returned no plan.');
    return plan;
  }

  /**
   * Returns the target plan for a repo id.
   * @param plan Migration plan.
   * @param repoId Repo id.
   */
  function target(plan: MigrationPlan, repoId: string) {
    const found = plan.targets.find((item) => item.repo.id === repoId);
    assert.ok(found, `No target ${repoId}`);
    return found;
  }

  before(async () => {
    api = await getApi();
    const base = makeTempDir('migrate-');
    const masterFiles = {
      'AGENTS.md': 'v2\n',
      '.cursor/rules/a.mdc': 'rule a\n',
      '.cursor/rules/new.mdc': 'new rule\n',
      '.cursor/plans/m.plan.md': 'master plan\n'
    };
    main = createRepo(path.join(base, 'main'), masterFiles);
    first = createRepo(path.join(base, 'first'), {
      'AGENTS.md': 'v1\n',
      '.cursor/rules/a.mdc': 'rule a\n',
      '.cursor/rules/stale.mdc': 'stale\n',
      '.cursor/plans/t.plan.md': 'target plan\n'
    });
    second = createRepo(path.join(base, 'second'), {
      'AGENTS.md': 'v2\n',
      '.cursor/rules/a.mdc': 'rule a\n',
      '.cursor/rules/new.mdc': 'new rule\n'
    });
    await writeRegistry(api, {
      version: 1,
      repos: [
        { id: 'main', label: 'Main', path: main },
        { id: 'first', label: 'First', path: first },
        { id: 'second', label: 'Second', path: second }
      ],
      workflows: [
        {
          id: 'sync',
          label: 'Sync',
          include: ['.cursor/**', 'AGENTS.md'],
          exclude: ['.cursor/plans/**'],
          repos: ['main', 'first', 'second'],
          master: 'main'
        }
      ]
    });
  });

  after(async () => {
    await vscode.commands.executeCommand('async-harness.migrate.clear');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  it('previews creates, updates, and unticked deletions for each target', async () => {
    const plan = await preview();
    assert.equal(plan.master.id, 'main');
    assert.deepEqual(plan.targets.map((item) => item.repo.id), ['first', 'second']);
    assert.deepEqual(
      target(plan, 'first').changes.map((change) => [change.relPath, change.kind, change.selected]),
      [
        ['.cursor/rules/new.mdc', 'create', true],
        ['.cursor/rules/stale.mdc', 'delete', false],
        ['AGENTS.md', 'update', true]
      ]
    );
    assert.deepEqual(target(plan, 'first').git, { kind: 'clean' });
    assert.deepEqual(target(plan, 'second').changes, []);
    assert.equal(api.getMigrationPlan(), plan);
  });

  it('reports uncommitted harness changes and ignores files outside the file set', async () => {
    writeFiles(second, { '.cursor/plans/local.plan.md': 'local\n', 'README.md': 'readme\n' });
    assert.deepEqual(target(await preview(), 'second').git, { kind: 'clean' });

    writeFiles(second, { 'AGENTS.md': 'local edit\n' });
    const dirty = target(await preview(), 'second');
    assert.deepEqual(dirty.git, { kind: 'dirty', paths: ['AGENTS.md'] });
    assert.deepEqual(dirty.changes.map((change) => [change.relPath, change.kind]), [['AGENTS.md', 'update']]);

    git(second, 'checkout', '--', 'AGENTS.md');
  });

  it('applies ticked changes and leaves unticked deletions alone', async () => {
    await preview();
    const summary = await vscode.commands.executeCommand<MigrationSummary | undefined>('async-harness.migrate.apply');
    assert.ok(summary, 'The apply command returned no summary.');
    assert.deepEqual(summary.targets.map((item) => item.repoId), ['first']);
    assert.deepEqual(summary.targets[0].outcome, {
      written: ['.cursor/rules/new.mdc', 'AGENTS.md'],
      deleted: [],
      skipped: [],
      failed: []
    });
    assert.equal(readFile(first, 'AGENTS.md'), 'v2\n');
    assert.equal(readFile(first, '.cursor/rules/new.mdc'), 'new rule\n');
    assert.equal(readFile(first, '.cursor/rules/stale.mdc'), 'stale\n');
    assert.equal(readFile(first, '.cursor/plans/t.plan.md'), 'target plan\n');
    assert.equal(readFile(first, '.cursor/plans/m.plan.md'), undefined);

    const rebuilt = api.getMigrationPlan();
    assert.ok(rebuilt);
    assert.deepEqual(target(rebuilt, 'first').changes.map((change) => change.kind), ['delete']);
  });

  it('skips a file that changed after the preview', async () => {
    commitAll(first, 'migrated');
    writeFiles(main, { 'AGENTS.md': 'v3\n' });
    const plan = await preview();
    assert.deepEqual(target(plan, 'first').changes.filter((c) => c.selected).map((c) => c.relPath), ['AGENTS.md']);

    writeFiles(first, { 'AGENTS.md': 'edited after preview\n' });
    const summary = await vscode.commands.executeCommand<MigrationSummary | undefined>('async-harness.migrate.apply', { confirm: false });
    assert.ok(summary);
    const firstOutcome = summary.targets.find((item) => item.repoId === 'first');
    assert.ok(firstOutcome);
    assert.deepEqual(firstOutcome.outcome.skipped, [{ relPath: 'AGENTS.md', reason: 'the target file changed after the preview' }]);
    assert.equal(readFile(first, 'AGENTS.md'), 'edited after preview\n');
  });
});

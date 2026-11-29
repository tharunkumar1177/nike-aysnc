/**
 * Integration tests for the Compare commands on temporary git repos: pair status, diffs, copy,
 * swap, delete, and watcher refresh.
 */
import assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { AsyncHarnessApi } from '../../src/api';
import { createRepo, getApi, makeTempDir, readFile, samePath, waitFor, writeFiles, writeRegistry } from './helpers';

describe('Compare', () => {
  let api: AsyncHarnessApi;
  let alpha: string;
  let beta: string;

  /**
   * Returns the current compare entries as [path, state] pairs.
   */
  async function states(): Promise<[string, string][]> {
    return (await api.getCompareEntries('harness')).map((node) => [node.entry.relPath, node.entry.state]);
  }

  /**
   * Returns the compare item for a path.
   * @param relPath Repo-relative path.
   */
  async function nodeFor(relPath: string) {
    const node = (await api.getCompareEntries('harness')).find((item) => item.entry.relPath === relPath);
    assert.ok(node, `No compare entry for ${relPath}`);
    return node;
  }

  /**
   * Returns the input of the active diff tab once one is open.
   */
  async function activeDiff(): Promise<vscode.TabInputTextDiff> {
    let input: unknown;
    await waitFor(() => {
      input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputTextDiff;
    }, 'a diff editor');
    return input as vscode.TabInputTextDiff;
  }

  before(async () => {
    api = await getApi();
    const base = makeTempDir('compare-');
    alpha = createRepo(path.join(base, 'alpha'), {
      'AGENTS.md': 'master agents\n',
      '.cursor/rules/shared.mdc': 'same\n',
      '.cursor/rules/only-alpha.mdc': 'alpha only\n',
      '.cursor/plans/a.plan.md': 'alpha plan\n'
    });
    beta = createRepo(path.join(base, 'beta'), {
      'AGENTS.md': 'beta agents\n',
      '.cursor/rules/shared.mdc': 'same\n',
      '.cursor/rules/only-beta.mdc': 'beta only\n',
      '.cursor/plans/b.plan.md': 'beta plan\n',
      'README.md': 'not part of the harness\n'
    });
    await writeRegistry(api, {
      version: 1,
      repos: [
        { id: 'alpha', label: 'Alpha', path: alpha },
        { id: 'beta', label: 'Beta', path: beta }
      ],
      workflows: [
        {
          id: 'harness',
          label: 'Harness',
          include: ['.cursor/**', 'AGENTS.md'],
          exclude: ['.cursor/plans/**'],
          repos: ['alpha', 'beta'],
          master: 'alpha'
        }
      ]
    });
  });

  after(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  it('lists modified and one-sided files and hides identical and excluded files', async () => {
    await vscode.commands.executeCommand('async-harness.compare.selectPair', 'harness', 'beta', 'alpha');
    assert.deepEqual(await states(), [
      ['.cursor/rules/only-alpha.mdc', 'rightOnly'],
      ['.cursor/rules/only-beta.mdc', 'leftOnly'],
      ['AGENTS.md', 'modified']
    ]);
  });

  it('opens the built-in diff on the two real files', async () => {
    await vscode.commands.executeCommand('async-harness.compare.openDiff', await nodeFor('AGENTS.md'));
    const input = await activeDiff();
    assert.ok(samePath(input.original.fsPath, path.join(beta, 'AGENTS.md')), input.original.toString());
    assert.ok(samePath(input.modified.fsPath, path.join(alpha, 'AGENTS.md')), input.modified.toString());
  });

  it('diffs a one-sided file against an empty read-only document', async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('async-harness.compare.openDiff', await nodeFor('.cursor/rules/only-beta.mdc'));
    const input = await activeDiff();
    assert.ok(samePath(input.original.fsPath, path.join(beta, '.cursor', 'rules', 'only-beta.mdc')));
    assert.equal(input.modified.scheme, 'async-harness-empty');
    const empty = await vscode.workspace.openTextDocument(input.modified);
    assert.equal(empty.getText(), '');
  });

  it('copies a whole file to the right side', async () => {
    const copied = await vscode.commands.executeCommand('async-harness.compare.copyToRight', await nodeFor('.cursor/rules/only-beta.mdc'));
    assert.equal(copied, true);
    assert.equal(readFile(alpha, '.cursor/rules/only-beta.mdc'), 'beta only\n');
    assert.deepEqual(await states(), [
      ['.cursor/rules/only-alpha.mdc', 'rightOnly'],
      ['AGENTS.md', 'modified']
    ]);
  });

  it('swaps sides', async () => {
    await vscode.commands.executeCommand('async-harness.compare.swapSides', 'harness');
    const nodes = await api.getCompareEntries('harness');
    assert.equal(nodes[0].pair.left.id, 'alpha');
    assert.equal(nodes[0].pair.right.id, 'beta');
    assert.deepEqual(await states(), [
      ['.cursor/rules/only-alpha.mdc', 'leftOnly'],
      ['AGENTS.md', 'modified']
    ]);
  });

  it('deletes a file from one side', async () => {
    const deleted = await vscode.commands.executeCommand(
      'async-harness.compare.deleteLeft',
      await nodeFor('.cursor/rules/only-alpha.mdc'),
      { confirm: false }
    );
    assert.equal(deleted, true);
    assert.equal(readFile(alpha, '.cursor/rules/only-alpha.mdc'), undefined);
    assert.deepEqual(await states(), [['AGENTS.md', 'modified']]);
  });

  it('refreshes when a harness file changes on disk', async () => {
    writeFiles(beta, { '.cursor/rules/shared.mdc': 'changed in beta\n' });
    await waitFor(async () => (await states()).some(([relPath]) => relPath === '.cursor/rules/shared.mdc'), 'the watcher refresh');
    assert.deepEqual(await states(), [
      ['.cursor/rules/shared.mdc', 'modified'],
      ['AGENTS.md', 'modified']
    ]);
  });
});

/**
 * Integration tests for the registry commands: open the registry, add a repo, add a workflow, and
 * reject a change that breaks a registry rule.
 */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { AsyncHarnessApi } from '../../src/api';
import { getApi, makeTempDir, samePath, waitFor, writeRegistry } from './helpers';

describe('Registry commands', () => {
  let api: AsyncHarnessApi;
  let one: string;
  let two: string;
  let three: string;

  /**
   * Reads and parses the registry file.
   */
  function readRegistry(): { repos: { id: string; label: string; path: string }[]; workflows: { id: string; repos: string[]; master: string }[] } {
    return JSON.parse(fs.readFileSync(api.registryPath, 'utf8'));
  }

  before(async () => {
    api = await getApi();
    const base = makeTempDir('registry-');
    [one, two, three] = ['one', 'two', 'three'].map((name) => {
      const folder = path.join(base, name);
      fs.mkdirSync(folder);
      return folder;
    });
    await writeRegistry(api, { version: 1, repos: [], workflows: [] });
  });

  after(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  it('opens the registry file in an editor', async () => {
    await vscode.commands.executeCommand('async-harness.openRegistry');
    await waitFor(() => {
      const uri = vscode.window.activeTextEditor?.document.uri;
      return uri !== undefined && samePath(uri.fsPath, api.registryPath);
    }, 'the registry editor');
  });

  it('adds repos with derived and explicit ids', async () => {
    const first = await vscode.commands.executeCommand('async-harness.addRepo', { path: one, label: 'Repo One' });
    const second = await vscode.commands.executeCommand('async-harness.addRepo', { path: two, id: 'two' });
    assert.deepEqual(first, { id: 'repo-one', label: 'Repo One', path: one });
    assert.deepEqual(second, { id: 'two', label: 'two', path: two });
    assert.deepEqual(readRegistry().repos.map((repo) => repo.id), ['repo-one', 'two']);
  });

  it('adds a workflow', async () => {
    await vscode.commands.executeCommand('async-harness.addRepo', { path: three, id: 'three' });
    const workflow = await vscode.commands.executeCommand('async-harness.addWorkflow', {
      id: 'flow',
      label: 'Flow',
      include: ['.cursor/**', 'AGENTS.md'],
      exclude: ['.cursor/plans/**'],
      repos: ['repo-one', 'two'],
      master: 'repo-one'
    });
    assert.ok(workflow);
    assert.deepEqual(readRegistry().workflows, [
      {
        id: 'flow',
        label: 'Flow',
        include: ['.cursor/**', 'AGENTS.md'],
        exclude: ['.cursor/plans/**'],
        repos: ['repo-one', 'two'],
        master: 'repo-one'
      }
    ]);
  });

  it('rejects a workflow that reuses a repo and leaves the file unchanged', async () => {
    const original = fs.readFileSync(api.registryPath, 'utf8');
    const result = await vscode.commands.executeCommand('async-harness.addWorkflow', {
      id: 'other',
      label: 'Other',
      include: ['AGENTS.md'],
      repos: ['two', 'three'],
      master: 'three'
    });
    assert.equal(result, undefined);
    assert.equal(fs.readFileSync(api.registryPath, 'utf8'), original);
  });

  it('rejects a repo folder that does not exist', async () => {
    const result = await vscode.commands.executeCommand('async-harness.addRepo', { path: path.join(one, 'missing') });
    assert.equal(result, undefined);
    assert.equal(readRegistry().repos.length, 3);
  });
});

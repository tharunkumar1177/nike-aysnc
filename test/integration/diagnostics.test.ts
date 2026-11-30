/**
 * Integration tests for runtime diagnostics: the Show Diagnostics command, the watchers it
 * reports, and a refresh after a file-set root folder is created on disk.
 */
import assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { AsyncHarnessApi } from '../../src/api';
import type { DiagnosticsReport } from '../../src/diagnostics/report';
import { createRepo, getApi, makeTempDir, samePath, waitFor, writeFiles, writeRegistry } from './helpers';

describe('Diagnostics', () => {
  let api: AsyncHarnessApi;
  let alpha: string;
  let beta: string;

  before(async () => {
    api = await getApi();
    const base = makeTempDir('diagnostics-');
    alpha = createRepo(path.join(base, 'alpha'), {
      'AGENTS.md': 'alpha agents\n',
      '.cursor/rules/a.mdc': 'alpha rule\n',
      'node_modules/pkg/index.js': 'not part of the harness\n'
    });
    beta = createRepo(path.join(base, 'beta'), { 'AGENTS.md': 'beta agents\n' });
    await writeRegistry(api, {
      version: 1,
      repos: [
        { id: 'alpha', label: 'Alpha', path: alpha },
        { id: 'beta', label: 'Beta', path: beta }
      ],
      workflows: [
        { id: 'diag', label: 'Diag', include: ['.cursor/**', 'AGENTS.md'], exclude: [], repos: ['alpha', 'beta'], master: 'alpha' }
      ]
    });
    await vscode.commands.executeCommand('async-harness.compare.selectPair', 'diag', 'alpha', 'beta');
  });

  after(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  it('writes a report that lists the registry and the watched file-set roots', async () => {
    const report = await vscode.commands.executeCommand<DiagnosticsReport>('async-harness.diagnostics.show');
    assert.ok(report, 'The command returned no report.');
    assert.ok(samePath(report.registryPath, api.registryPath));
    assert.equal(report.repoCount, 2);
    assert.equal(report.workflowCount, 1);
    assert.equal(report.pairedWorkflows, 1);
    const watches = (base: string, pattern: string): boolean =>
      report.watched.some((watch) => samePath(watch.base, base) && watch.pattern === pattern);
    for (const repo of [alpha, beta]) {
      assert.ok(watches(path.join(repo, '.cursor'), '**/*'), `No .cursor watcher for ${repo}`);
      assert.ok(watches(repo, '.cursor'), `No watcher for the .cursor folder itself in ${repo}`);
      assert.ok(watches(repo, 'AGENTS.md'), `No AGENTS.md watcher for ${repo}`);
      assert.ok(!watches(repo, '**/*'), `The whole repo ${repo} is watched`);
    }
    assert.ok(report.recentOperations.some((op) => op.label === 'registry.reload'), 'No registry reload was timed.');
    assert.ok(report.memoryMb.heapUsed > 0);
  });

  it('matches the report the API returns', () => {
    const report = api.getDiagnostics();
    assert.equal(report.workflowCount, 1);
    assert.ok(report.watched.length >= 6);
  });

  it('refreshes when a file-set root folder is created after pairing', async () => {
    const entries = async (): Promise<string[]> => (await api.getCompareEntries('diag')).map((node) => node.entry.relPath);
    assert.deepEqual(await entries(), ['.cursor/rules/a.mdc', 'AGENTS.md']);
    writeFiles(beta, { '.cursor/rules/a.mdc': 'alpha rule\n' });
    await waitFor(async () => !(await entries()).includes('.cursor/rules/a.mdc'), 'the refresh after .cursor was created');
    writeFiles(beta, { '.cursor/rules/b.mdc': 'beta rule\n' });
    await waitFor(async () => (await entries()).includes('.cursor/rules/b.mdc'), 'the refresh inside the new .cursor folder');
  });
});

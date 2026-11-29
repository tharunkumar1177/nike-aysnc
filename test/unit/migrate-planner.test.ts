/**
 * Unit tests for migration planning: change kinds, default ticks, and plan building on real folders.
 */
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GitRunner } from '../../src/migrate/gitStatus';
import { buildMigrationPlan, planChanges } from '../../src/migrate/planner';
import type { RepoEntry, WorkflowEntry } from '../../src/registry/types';

describe('planChanges', () => {
  it('creates, updates, and deletes, with deletions unticked', () => {
    const master = new Map([
      ['new.md', 'm1'],
      ['changed.md', 'm2'],
      ['same.md', 's']
    ]);
    const target = new Map([
      ['changed.md', 't2'],
      ['same.md', 's'],
      ['stale.md', 't3']
    ]);
    expect(planChanges(master, target)).toEqual([
      { relPath: 'changed.md', kind: 'update', masterHash: 'm2', targetHash: 't2', selected: true },
      { relPath: 'new.md', kind: 'create', masterHash: 'm1', selected: true },
      { relPath: 'stale.md', kind: 'delete', targetHash: 't3', selected: false }
    ]);
  });
});

describe('buildMigrationPlan', () => {
  let base: string;
  const repos: Record<string, RepoEntry> = {};
  const cleanGit: GitRunner = async (args) => (args[0] === 'rev-parse' ? '\n' : '');

  /**
   * Writes a file under a repo folder.
   * @param repo Repo id.
   * @param relPath Repo-relative path.
   * @param content File contents.
   */
  async function put(repo: string, relPath: string, content: string): Promise<void> {
    const absPath = path.join(repos[repo].path, ...relPath.split('/'));
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, content);
  }

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'async-plan-'));
    for (const id of ['alpha', 'beta', 'gamma']) {
      repos[id] = { id, label: id.toUpperCase(), path: path.join(base, id) };
      await fs.mkdir(repos[id].path);
    }
  });

  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
  });

  const workflow: WorkflowEntry = {
    id: 'flow',
    label: 'Flow',
    include: ['.cursor/**', 'AGENTS.md'],
    exclude: ['.cursor/plans/**'],
    repos: ['alpha', 'beta', 'gamma'],
    master: 'alpha'
  };

  it('plans every non-master member and ignores excluded files', async () => {
    await put('alpha', 'AGENTS.md', 'master');
    await put('alpha', '.cursor/rules/a.mdc', 'rule');
    await put('alpha', '.cursor/plans/p.md', 'plan');
    await put('beta', 'AGENTS.md', 'old');
    await put('beta', '.cursor/plans/q.md', 'other plan');
    await put('gamma', 'AGENTS.md', 'master');
    await put('gamma', '.cursor/rules/a.mdc', 'rule');

    const plan = await buildMigrationPlan(workflow, Object.values(repos), cleanGit);
    expect(plan.master.id).toBe('alpha');
    expect(plan.targets.map((t) => t.repo.id)).toEqual(['beta', 'gamma']);
    expect(plan.targets[0].changes.map((c) => [c.relPath, c.kind])).toEqual([
      ['.cursor/rules/a.mdc', 'create'],
      ['AGENTS.md', 'update']
    ]);
    expect(plan.targets[0].git).toEqual({ kind: 'clean' });
    expect(plan.targets[1].changes).toEqual([]);
  });

  it('reports a target that cannot be scanned without failing the plan', async () => {
    await fs.rm(repos.gamma.path, { recursive: true });
    const plan = await buildMigrationPlan(workflow, Object.values(repos), cleanGit);
    const gamma = plan.targets.find((t) => t.repo.id === 'gamma');
    expect(gamma?.error).toContain('Repo folder not found');
    expect(gamma?.changes).toEqual([]);
  });

  it('fails when the master is not registered', async () => {
    await expect(buildMigrationPlan(workflow, [repos.beta], cleanGit)).rejects.toThrow('master repo "alpha"');
  });
});

/**
 * Unit tests for git porcelain parsing and uncommitted-change detection on real temporary repos.
 */
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileSetMatcher } from '../../src/fileset/match';
import { checkUncommitted, parsePorcelainZ } from '../../src/migrate/gitStatus';

describe('parsePorcelainZ', () => {
  it('parses modified, untracked, staged, and renamed entries', () => {
    const output = [' M AGENTS.md', '?? .cursor/new file.md', 'A  .cursor/staged.md', 'R  .cursor/to.md', '.cursor/from.md', ''].join('\0');
    expect(parsePorcelainZ(output)).toEqual([
      'AGENTS.md',
      '.cursor/new file.md',
      '.cursor/staged.md',
      '.cursor/to.md',
      '.cursor/from.md'
    ]);
  });

  it('returns nothing for empty output', () => {
    expect(parsePorcelainZ('')).toEqual([]);
  });
});

describe('checkUncommitted', () => {
  let base: string;
  const matcher = createFileSetMatcher(['.cursor/**', 'AGENTS.md'], ['.cursor/plans/**']);

  /**
   * Runs git in a folder with a fixed identity.
   * @param cwd Working folder.
   * @param args Git arguments.
   */
  function git(cwd: string, ...args: string[]): void {
    execFileSync('git', ['-c', 'user.name=Async Tests', '-c', 'user.email=tests@async.invalid', '-c', 'core.autocrlf=false', ...args], {
      cwd,
      stdio: 'pipe'
    });
  }

  /**
   * Writes a file, creating folders.
   * @param absPath Absolute path.
   * @param content File contents.
   */
  async function put(absPath: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, content);
  }

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'async-git-'));
  });

  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
  });

  it('reports clean, then only dirty files inside the file set', async () => {
    git(base, 'init', '-q');
    await put(path.join(base, 'AGENTS.md'), 'a');
    await put(path.join(base, 'src', 'x.ts'), 'x');
    git(base, 'add', '-A');
    git(base, 'commit', '-q', '-m', 'init');
    expect(await checkUncommitted(base, matcher)).toEqual({ kind: 'clean' });

    await put(path.join(base, 'src', 'x.ts'), 'changed');
    await put(path.join(base, '.cursor', 'plans', 'p.md'), 'plan');
    expect(await checkUncommitted(base, matcher)).toEqual({ kind: 'clean' });

    await put(path.join(base, 'AGENTS.md'), 'changed');
    await put(path.join(base, '.cursor', 'rules', 'new.mdc'), 'new');
    expect(await checkUncommitted(base, matcher)).toEqual({ kind: 'dirty', paths: ['.cursor/rules/new.mdc', 'AGENTS.md'] });
  });

  it('maps paths when the repo folder is a subfolder of the work tree', async () => {
    git(base, 'init', '-q');
    const sub = path.join(base, 'packages', 'app');
    await put(path.join(sub, 'AGENTS.md'), 'a');
    await put(path.join(base, 'AGENTS.md'), 'root');
    git(base, 'add', '-A');
    git(base, 'commit', '-q', '-m', 'init');
    await put(path.join(sub, 'AGENTS.md'), 'changed');
    await put(path.join(base, 'AGENTS.md'), 'root changed');
    expect(await checkUncommitted(sub, matcher)).toEqual({ kind: 'dirty', paths: ['AGENTS.md'] });
  });

  it('reports unavailable outside a git repo', async () => {
    const check = await checkUncommitted(base, matcher, async () => {
      throw new Error('fatal: not a git repository');
    });
    expect(check).toEqual({ kind: 'unavailable', reason: 'fatal: not a git repository' });
  });
});

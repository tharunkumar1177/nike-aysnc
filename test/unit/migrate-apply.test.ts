/**
 * Unit tests for hash-guarded migration apply.
 */
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashBytes } from '../../src/fileset/hash';
import { applyChanges } from '../../src/migrate/apply';
import type { PlannedChange } from '../../src/migrate/planner';

let base: string;
let master: string;
let target: string;

/**
 * Writes a file, creating folders.
 * @param root Repo folder.
 * @param relPath Repo-relative path.
 * @param content File contents.
 */
async function put(root: string, relPath: string, content: string): Promise<void> {
  const absPath = path.join(root, ...relPath.split('/'));
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, content);
}

/**
 * Reads a file, or returns undefined when it is missing.
 * @param root Repo folder.
 * @param relPath Repo-relative path.
 */
async function read(root: string, relPath: string): Promise<string | undefined> {
  return fs.readFile(path.join(root, ...relPath.split('/')), 'utf8').catch(() => undefined);
}

/**
 * Hashes a string as UTF-8.
 * @param text Text.
 */
function h(text: string): string {
  return hashBytes(Buffer.from(text));
}

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'async-apply-'));
  master = path.join(base, 'master');
  target = path.join(base, 'target');
  await fs.mkdir(master);
  await fs.mkdir(target);
});

afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

describe('applyChanges', () => {
  it('creates, updates, and deletes selected files and ignores unselected ones', async () => {
    await put(master, '.cursor/new.md', 'new');
    await put(master, 'AGENTS.md', 'master');
    await put(target, 'AGENTS.md', 'old');
    await put(target, 'stale.md', 'stale');
    await put(target, 'keep.md', 'keep');
    const changes: PlannedChange[] = [
      { relPath: '.cursor/new.md', kind: 'create', masterHash: h('new'), selected: true },
      { relPath: 'AGENTS.md', kind: 'update', masterHash: h('master'), targetHash: h('old'), selected: true },
      { relPath: 'stale.md', kind: 'delete', targetHash: h('stale'), selected: true },
      { relPath: 'keep.md', kind: 'delete', targetHash: h('keep'), selected: false }
    ];
    const outcome = await applyChanges(master, target, changes);
    expect(outcome).toEqual({ written: ['.cursor/new.md', 'AGENTS.md'], deleted: ['stale.md'], skipped: [], failed: [] });
    expect(await read(target, '.cursor/new.md')).toBe('new');
    expect(await read(target, 'AGENTS.md')).toBe('master');
    expect(await read(target, 'stale.md')).toBeUndefined();
    expect(await read(target, 'keep.md')).toBe('keep');
  });

  it('skips files whose target or master changed after the preview', async () => {
    await put(master, 'a.md', 'master a');
    await put(master, 'b.md', 'master b now');
    await put(master, 'c.md', 'master c');
    await put(target, 'a.md', 'edited after preview');
    await put(target, 'b.md', 'old b');
    await put(target, 'c.md', 'appeared');
    const changes: PlannedChange[] = [
      { relPath: 'a.md', kind: 'update', masterHash: h('master a'), targetHash: h('old a'), selected: true },
      { relPath: 'b.md', kind: 'update', masterHash: h('master b'), targetHash: h('old b'), selected: true },
      { relPath: 'c.md', kind: 'create', masterHash: h('master c'), selected: true },
      { relPath: 'gone.md', kind: 'delete', targetHash: h('gone'), selected: true }
    ];
    const outcome = await applyChanges(master, target, changes);
    expect(outcome.written).toEqual([]);
    expect(outcome.skipped).toEqual([
      { relPath: 'a.md', reason: 'the target file changed after the preview' },
      { relPath: 'b.md', reason: 'the master file changed after the preview' },
      { relPath: 'c.md', reason: 'the target file was created after the preview' },
      { relPath: 'gone.md', reason: 'the target file was removed after the preview' }
    ]);
    expect(await read(target, 'a.md')).toBe('edited after preview');
    expect(await read(target, 'b.md')).toBe('old b');
  });

  it('records failures and continues with the next file', async () => {
    await put(master, 'ok.md', 'ok');
    const changes: PlannedChange[] = [
      { relPath: '../escape.md', kind: 'create', masterHash: h('x'), selected: true },
      { relPath: 'ok.md', kind: 'create', masterHash: h('ok'), selected: true }
    ];
    const outcome = await applyChanges(master, target, changes);
    expect(outcome.failed).toEqual([{ relPath: '../escape.md', error: 'Invalid repo-relative path: ../escape.md' }]);
    expect(outcome.written).toEqual(['ok.md']);
  });
});

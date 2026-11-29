/**
 * Unit tests for walking, hashing, and snapshotting file sets on real temporary folders.
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashFile, hashFileIfExists } from '../../src/fileset/hash';
import { createFileSetMatcher } from '../../src/fileset/match';
import { snapshotFileSet } from '../../src/fileset/snapshot';
import { listFileSet } from '../../src/fileset/walk';

let root: string;

/**
 * Writes a file under the temporary repo, creating folders.
 * @param relPath Repo-relative POSIX path.
 * @param content File contents.
 */
async function put(relPath: string, content: string): Promise<void> {
  const absPath = path.join(root, ...relPath.split('/'));
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, content);
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'async-walk-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('listFileSet', () => {
  it('lists matching files sorted and skips excluded, git, and node_modules content', async () => {
    await put('AGENTS.md', 'a');
    await put('.cursor/rules/b.mdc', 'b');
    await put('.cursor/agents/coder.md', 'c');
    await put('.cursor/plans/p.plan.md', 'p');
    await put('.cursor/node_modules/x.md', 'x');
    await put('.git/config', 'g');
    await put('src/index.ts', 's');
    const matcher = createFileSetMatcher(['.cursor/**', 'AGENTS.md', '**/config'], ['.cursor/plans/**']);
    expect(await listFileSet(root, matcher)).toEqual(['.cursor/agents/coder.md', '.cursor/rules/b.mdc', 'AGENTS.md']);
  });

  it('treats missing include roots as empty', async () => {
    const matcher = createFileSetMatcher(['.cursor/**', 'AGENTS.md'], []);
    expect(await listFileSet(root, matcher)).toEqual([]);
  });

  it('ignores a plain pattern that names a folder', async () => {
    await put('.cursor/a.md', 'a');
    expect(await listFileSet(root, createFileSetMatcher(['.cursor'], []))).toEqual([]);
  });

  it('fails when the repo folder is missing', async () => {
    await expect(listFileSet(path.join(root, 'missing'), createFileSetMatcher(['**'], []))).rejects.toThrow(
      'Repo folder not found'
    );
  });
});

describe('hashing and snapshots', () => {
  it('hashes raw bytes with SHA-256 and distinguishes line endings', async () => {
    await put('lf.md', 'line\n');
    await put('crlf.md', 'line\r\n');
    const expected = createHash('sha256').update('line\n').digest('hex');
    expect(await hashFile(path.join(root, 'lf.md'))).toBe(expected);
    expect(await hashFile(path.join(root, 'crlf.md'))).not.toBe(expected);
    expect(await hashFileIfExists(path.join(root, 'missing.md'))).toBeUndefined();
  });

  it('maps each file to its digest', async () => {
    await put('AGENTS.md', 'agents');
    await put('.cursor/a.md', 'a');
    const snapshot = await snapshotFileSet(root, createFileSetMatcher(['.cursor/**', 'AGENTS.md'], []));
    expect([...snapshot.keys()]).toEqual(['.cursor/a.md', 'AGENTS.md']);
    expect(snapshot.get('AGENTS.md')).toBe(createHash('sha256').update('agents').digest('hex'));
  });
});

/**
 * Unit tests for repo-relative path conversion and atomic writes.
 */
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareRelPaths, toAbsolutePath, toRelativePath } from '../../src/fileset/paths';
import { writeFileAtomic } from '../../src/fsutil/atomicWrite';

describe('repo-relative paths', () => {
  const root = path.resolve(os.tmpdir(), 'repo');

  it('round-trips between relative and absolute paths', () => {
    const absPath = toAbsolutePath(root, '.cursor/rules/a.mdc');
    expect(absPath).toBe(path.join(root, '.cursor', 'rules', 'a.mdc'));
    expect(toRelativePath(root, absPath)).toBe('.cursor/rules/a.mdc');
    expect(toAbsolutePath(root, '')).toBe(root);
  });

  it.each(['../x', 'a/../../x', '/abs', 'a//b', './a', 'a\\b'])('rejects %j', (relPath) => {
    expect(() => toAbsolutePath(root, relPath)).toThrow('Invalid repo-relative path');
  });

  it('returns undefined for the root and for paths outside it', () => {
    expect(toRelativePath(root, root)).toBeUndefined();
    expect(toRelativePath(root, path.resolve(root, '..', 'other', 'a.md'))).toBeUndefined();
  });

  it('orders by code unit', () => {
    expect(['b', 'B', '.a', 'a'].sort(compareRelPaths)).toEqual(['.a', 'B', 'a', 'b']);
  });
});

describe('writeFileAtomic', () => {
  it('creates folders, replaces existing files, and leaves no temporary files', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'async-atomic-'));
    try {
      const target = path.join(dir, 'nested', 'file.md');
      await writeFileAtomic(target, 'first');
      await writeFileAtomic(target, new TextEncoder().encode('second'));
      expect(await fs.readFile(target, 'utf8')).toBe('second');
      expect(await fs.readdir(path.dirname(target))).toEqual(['file.md']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

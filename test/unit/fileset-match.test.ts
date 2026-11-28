/**
 * Unit tests for file-set matching and walk-root derivation.
 */
import { describe, expect, it } from 'vitest';
import { computeWalkRoots, createFileSetMatcher } from '../../src/fileset/match';

describe('createFileSetMatcher', () => {
  const matcher = createFileSetMatcher(['.cursor/**', 'AGENTS.md'], ['.cursor/plans/**']);

  it('includes dot folders and plain files', () => {
    expect(matcher.includes('.cursor/rules/style.mdc')).toBe(true);
    expect(matcher.includes('.cursor/agents/.hidden.md')).toBe(true);
    expect(matcher.includes('AGENTS.md')).toBe(true);
  });

  it('applies excludes and ignores everything else', () => {
    expect(matcher.includes('.cursor/plans/next.plan.md')).toBe(false);
    expect(matcher.includes('docs/AGENTS.md')).toBe(false);
    expect(matcher.includes('README.md')).toBe(false);
    expect(matcher.includes('')).toBe(false);
  });

  it('never includes in-flight temporary files', () => {
    expect(matcher.includes('.cursor/.rule.md.abc123.async-tmp')).toBe(false);
  });

  it('matches nothing with no include patterns', () => {
    expect(createFileSetMatcher([], []).includes('AGENTS.md')).toBe(false);
  });

  it('uses POSIX semantics regardless of platform', () => {
    expect(matcher.includes('.cursor\\rules\\style.mdc')).toBe(false);
  });
});

describe('computeWalkRoots', () => {
  it('walks static bases for globs and checks plain files directly', () => {
    expect(computeWalkRoots(['.cursor/**', 'AGENTS.md', 'docs/agents/*.md'])).toEqual([
      { path: '.cursor', isFile: false },
      { path: 'AGENTS.md', isFile: true },
      { path: 'docs/agents', isFile: false }
    ]);
  });

  it('drops roots inside another folder root and duplicates', () => {
    expect(computeWalkRoots(['.cursor/**', '.cursor/rules/*.mdc', '.cursor/**', '.cursor/hooks.json'])).toEqual([
      { path: '.cursor', isFile: false }
    ]);
  });

  it('walks the whole repo for patterns without a static base', () => {
    expect(computeWalkRoots(['**/*.mdc', 'AGENTS.md'])).toEqual([{ path: '', isFile: false }]);
  });
});

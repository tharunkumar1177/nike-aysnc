/**
 * Unit tests for pure registry operations and id suggestions.
 */
import { describe, expect, it } from 'vitest';
import { suggestId, unassignedRepos, withRepo, withWorkflow } from '../../src/registry/mutate';
import { emptyRegistry } from '../../src/registry/types';

describe('registry mutations', () => {
  it('adds repos and workflows without changing the input', () => {
    const empty = emptyRegistry();
    const withA = withRepo(empty, { id: 'a', label: 'A', path: '/a' });
    const withFlow = withWorkflow(withA, { id: 'f', label: 'F', include: ['x'], exclude: [], repos: ['a'], master: 'a' });
    expect(empty.repos).toHaveLength(0);
    expect(withA.repos).toHaveLength(1);
    expect(withFlow.workflows[0].id).toBe('f');
  });

  it('lists repos that are not in a workflow', () => {
    const registry = withWorkflow(
      withRepo(withRepo(emptyRegistry(), { id: 'a', label: 'A', path: '/a' }), { id: 'b', label: 'B', path: '/b' }),
      { id: 'f', label: 'F', include: ['x'], exclude: [], repos: ['a'], master: 'a' }
    );
    expect(unassignedRepos(registry).map((repo) => repo.id)).toEqual(['b']);
  });

  it('suggests valid, unused ids', () => {
    expect(suggestId('Alpha App', new Set())).toBe('alpha-app');
    expect(suggestId('Alpha App', new Set(['alpha-app', 'alpha-app-2']))).toBe('alpha-app-3');
    expect(suggestId('  __Beta!! ', new Set())).toBe('beta');
    expect(suggestId('***', new Set())).toBe('item');
  });
});

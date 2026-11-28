/**
 * Unit tests for registry validation: structure, ids, paths, patterns, and workflow ownership.
 */
import { describe, expect, it } from 'vitest';
import { pathKey, validateNewId, validatePattern, validateRegistry } from '../../src/registry/validate';

/**
 * Returns a valid POSIX registry document that tests modify.
 */
function validDocument(): Record<string, unknown> {
  return {
    version: 1,
    repos: [
      { id: 'alpha', label: 'Alpha app', path: '/work/alpha' },
      { id: 'beta', label: 'Beta site', path: '/src/beta' },
      { id: 'gamma', label: 'Gamma', path: '/src/gamma' }
    ],
    workflows: [
      {
        id: 'agent-orchestration',
        label: 'Agent orchestration',
        include: ['.cursor/**', 'AGENTS.md'],
        exclude: ['.cursor/plans/**'],
        repos: ['alpha', 'beta'],
        master: 'alpha'
      }
    ]
  };
}

/**
 * Validates a document with POSIX path rules.
 * @param doc Document to validate.
 */
function validatePosix(doc: unknown) {
  return validateRegistry(doc, { platform: 'linux' });
}

describe('validateRegistry', () => {
  it('accepts a valid registry and returns it typed', () => {
    const result = validatePosix(validDocument());
    expect(result.errors).toEqual([]);
    expect(result.registry?.workflows[0].master).toBe('alpha');
  });

  it('defaults a missing exclude list to empty', () => {
    const doc = validDocument();
    delete (doc.workflows as Record<string, unknown>[])[0].exclude;
    expect(validatePosix(doc).registry?.workflows[0].exclude).toEqual([]);
  });

  it('allows a $schema property', () => {
    expect(validatePosix({ ...validDocument(), $schema: './schema.json' }).errors).toEqual([]);
  });

  it('rejects non-objects, wrong versions, and unknown keys', () => {
    expect(validatePosix([]).errors).toEqual(['The registry must be a JSON object.']);
    expect(validatePosix({ ...validDocument(), version: 2 }).errors).toContain('"version" must be 1.');
    expect(validatePosix({ ...validDocument(), extra: true }).errors).toContain('The registry has an unknown property "extra".');
  });

  it('rejects duplicate repo and workflow ids', () => {
    const doc = validDocument();
    (doc.repos as unknown[]).push({ id: 'alpha', label: 'Other', path: '/other' });
    (doc.workflows as unknown[]).push({ id: 'agent-orchestration', label: 'X', include: ['a'], repos: ['gamma'], master: 'gamma' });
    const errors = validatePosix(doc).errors;
    expect(errors).toContain('Repo id "alpha" is used more than once.');
    expect(errors).toContain('Workflow id "agent-orchestration" is used more than once.');
  });

  it('rejects invalid ids', () => {
    const doc = validDocument();
    (doc.repos as Record<string, unknown>[])[2].id = 'Gamma Repo';
    expect(validatePosix(doc).errors.some((e) => e.includes('repos[2].id'))).toBe(true);
  });

  it('rejects a master that is not a member', () => {
    const doc = validDocument();
    (doc.workflows as Record<string, unknown>[])[0].master = 'gamma';
    expect(validatePosix(doc).errors).toContain(
      'Workflow "agent-orchestration" has master "gamma", which is not one of its repos.'
    );
  });

  it('rejects unknown repo references', () => {
    const doc = validDocument();
    (doc.workflows as Record<string, unknown>[])[0].repos = ['alpha', 'delta'];
    expect(validatePosix(doc).errors).toContain('Workflow "agent-orchestration" lists unknown repo "delta".');
  });

  it('rejects a repo that belongs to two workflows', () => {
    const doc = validDocument();
    (doc.workflows as unknown[]).push({ id: 'docs', label: 'Docs', include: ['docs/**'], repos: ['beta', 'gamma'], master: 'gamma' });
    expect(validatePosix(doc).errors).toContain(
      'Repo "beta" belongs to workflows "agent-orchestration" and "docs"; a repo can belong to only one workflow.'
    );
  });

  it('rejects relative, duplicate, and nested repo paths', () => {
    const relative = validDocument();
    (relative.repos as Record<string, unknown>[])[0].path = 'work/alpha';
    expect(validatePosix(relative).errors).toContain('repos[0].path must be an absolute folder path.');

    const duplicate = validDocument();
    (duplicate.repos as Record<string, unknown>[])[1].path = '/work/alpha/';
    expect(validatePosix(duplicate).errors).toContain('Repos "alpha" and "beta" point to the same folder.');

    const nested = validDocument();
    (nested.repos as Record<string, unknown>[])[1].path = '/work/alpha/packages/beta';
    expect(validatePosix(nested).errors).toContain(
      'Repos "alpha" and "beta" are nested; repo folders must not contain each other.'
    );
  });

  it('compares Windows paths case-insensitively', () => {
    const doc = {
      version: 1,
      repos: [
        { id: 'a', label: 'A', path: 'C:\\Work\\Alpha' },
        { id: 'b', label: 'B', path: 'c:\\work\\alpha' }
      ],
      workflows: []
    };
    expect(validateRegistry(doc, { platform: 'win32' }).errors).toContain('Repos "a" and "b" point to the same folder.');
  });

  it('does not treat sibling folders with a shared prefix as nested', () => {
    const doc = validDocument();
    (doc.repos as Record<string, unknown>[])[1].path = '/work/alpha-two';
    expect(validatePosix(doc).errors).toEqual([]);
  });

  it('rejects an empty include list and bad patterns', () => {
    const doc = validDocument();
    const workflow = (doc.workflows as Record<string, unknown>[])[0];
    workflow.include = [];
    workflow.exclude = ['..\\secret'];
    const errors = validatePosix(doc).errors;
    expect(errors).toContain('workflows[0].include must list at least one pattern.');
    expect(errors.some((e) => e.includes('forward slashes'))).toBe(true);
  });
});

describe('validatePattern', () => {
  it.each([
    ['.cursor/**', undefined],
    ['AGENTS.md', undefined],
    ['**/*.mdc', undefined]
  ])('accepts %s', (pattern, expected) => {
    expect(validatePattern(pattern)).toBe(expected);
  });

  it.each(['', ' a', '/abs/**', 'C:/x', '!plans/**', 'a/../b', 'a\\b'])('rejects %j', (pattern) => {
    expect(validatePattern(pattern)).toBeTypeOf('string');
  });
});

describe('validateNewId', () => {
  it('checks the pattern and uniqueness', () => {
    expect(validateNewId('alpha', new Set())).toBeUndefined();
    expect(validateNewId('Alpha', new Set())).toBeTypeOf('string');
    expect(validateNewId('alpha', new Set(['alpha']))).toBe('The id "alpha" is already in use.');
  });
});

describe('pathKey', () => {
  it('normalizes trailing separators and Windows case', () => {
    expect(pathKey('/a/b/', 'linux')).toBe('/a/b');
    expect(pathKey('C:\\A\\B\\', 'win32')).toBe('c:\\a\\b');
  });
});

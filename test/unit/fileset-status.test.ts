/**
 * Unit tests for pair status classification.
 */
import { describe, expect, it } from 'vitest';
import { comparePair } from '../../src/fileset/status';

describe('comparePair', () => {
  it('classifies every path and sorts by path', () => {
    const left = new Map([
      ['b.md', 'h1'],
      ['same.md', 'h2'],
      ['left.md', 'h3']
    ]);
    const right = new Map([
      ['b.md', 'h9'],
      ['same.md', 'h2'],
      ['a-right.md', 'h4']
    ]);
    expect(comparePair(left, right)).toEqual([
      { relPath: 'a-right.md', state: 'rightOnly', leftHash: undefined, rightHash: 'h4' },
      { relPath: 'b.md', state: 'modified', leftHash: 'h1', rightHash: 'h9' },
      { relPath: 'left.md', state: 'leftOnly', leftHash: 'h3', rightHash: undefined },
      { relPath: 'same.md', state: 'identical', leftHash: 'h2', rightHash: 'h2' }
    ]);
  });

  it('returns nothing for two empty snapshots', () => {
    expect(comparePair(new Map(), new Map())).toEqual([]);
  });
});

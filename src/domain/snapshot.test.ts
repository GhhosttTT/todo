import { describe, expect, it } from 'vitest';
import { preferLatestSnapshot } from './snapshot';

describe('preferLatestSnapshot', () => {
  it('keeps a broadcast revision ahead of a late mutation response', () => {
    const current = { revision: 5, tasks: ['new'] };
    expect(preferLatestSnapshot(current, { revision: 4, tasks: ['old'] })).toBe(current);
  });

  it('accepts an initial snapshot and runtime-only updates at the same revision', () => {
    const initial = { revision: 3, mode: 'desktop' };
    const editing = { revision: 3, mode: 'editing' };
    expect(preferLatestSnapshot(null, initial)).toBe(initial);
    expect(preferLatestSnapshot(initial, editing)).toBe(editing);
  });
});

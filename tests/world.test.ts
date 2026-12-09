import { describe, expect, it } from 'vitest';
import { validateWorld } from '../src/core/validate';
import { World } from '../src/core/world';
import { buildWorldDef } from '../src/levels';

describe('level data', () => {
  it('passes validation', () => {
    expect(validateWorld(buildWorldDef())).toEqual([]);
  });
  it('constructs a world', () => {
    const w = new World(buildWorldDef());
    expect(w.player.room).toBe('court');
  });
});

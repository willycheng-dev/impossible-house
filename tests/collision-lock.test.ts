import { describe, expect, it } from 'vitest';
import { buildWorldDef } from '../src/levels';
import lock from './fixtures/world-collision.json?raw';

/**
 * The art upgrade must not move a single collider, doorway, trigger or spawn point.
 * This locks everything the simulation reads to the data recorded from the pre-upgrade build;
 * only render primitives and light presets are allowed to differ.
 * (The fixture was written by running this same serialisation in a checkout of commit d01ebf1.)
 */
const round = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);

function simulationData(): string {
  const d = buildWorldDef();
  const rooms = d.rooms.map((r) => ({
    id: r.id, chapter: r.chapter, bounds: r.bounds, spawn: r.spawn, outdoor: !!r.outdoor,
    colliders: r.colliders.map((c) => JSON.stringify(c, round)).sort(),
  }));
  return JSON.stringify({ rooms, endpoints: d.endpoints, fixedPairs: d.fixedPairs, controllers: d.controllers, carryables: d.carryables, sockets: d.sockets, gates: d.gates, zones: d.zones, chapters: d.chapters, start: d.start }, round, 1);
}

describe('collision and level logic are unchanged by the art upgrade', () => {
  it('matches the data recorded from the pre-upgrade build', () => {
    expect(simulationData()).toBe(lock);
  });
});

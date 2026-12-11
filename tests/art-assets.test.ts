import { describe, expect, it } from 'vitest';
import type { MatId, ModelPrim, ScatterPrim } from '../src/core/types';
import { buildWorldDef } from '../src/levels';
import { SURFACES } from '../src/render/materials';
import manifestRaw from '../public/art/manifest.json?raw';

interface Part { name: string }
interface Manifest { textures: Record<string, unknown>; models: Record<string, { parts?: Part[] }>; hdris: Record<string, unknown>; sky: Record<string, unknown> }
const manifest = JSON.parse(manifestRaw) as Manifest;

/** Which library assets the game actually places, room by room (also written out for the asset manifest document). */
function usage() {
  const d = buildWorldDef();
  const models: Record<string, { rooms: Record<string, number>; placed: number; instanced: number }> = {};
  const missing: string[] = [], badParts: string[] = [], mats = new Set<MatId>(), primitive: string[] = [];
  const note = (id: string, room: string, n: number, inst: boolean) => {
    const m = (models[id] ??= { rooms: {}, placed: 0, instanced: 0 });
    m.rooms[room] = (m.rooms[room] ?? 0) + n;
    if (inst) m.instanced += n; else m.placed += n;
  };
  for (const r of d.rooms) for (const p of r.prims) {
    if (p.kind === 'model') {
      const mp = p as ModelPrim, id = [mp.id, ...(mp.alt ?? [])].find((x) => manifest.models[x]);
      if (!id) { missing.push(`${r.id}:${mp.id}`); continue; }
      if (mp.part && !manifest.models[id]!.parts?.some((q) => q.name === mp.part || q.name.startsWith(mp.part!))) badParts.push(`${r.id}:${id}:${mp.part}`);
      note(id, r.id, 1, false);
    } else if (p.kind === 'scatter') {
      const sp = p as ScatterPrim;
      if (!manifest.models[sp.id]) { missing.push(`${r.id}:${sp.id}`); continue; }
      note(sp.id, r.id, sp.items.length, true);
    } else {
      if (p.mat) mats.add(p.mat);
      if (!r.id.startsWith('lab') && (p.kind === 'sphere' || p.kind === 'cone')) primitive.push(`${r.id}:${p.kind}`);
    }
  }
  const textures: Record<string, MatId[]> = {}, untextured: MatId[] = [], unresolved: string[] = [];
  for (const [id, s] of Object.entries(SURFACES) as [MatId, (typeof SURFACES)[keyof typeof SURFACES]][]) {
    if (!s.tex) { untextured.push(id); continue; }
    const t = s.tex.find((x) => manifest.textures[x]);
    if (!t) { unresolved.push(id); continue; }
    (textures[t] ??= []).push(id);
  }
  return { models, textures, untextured, missing, badParts, unresolved, primitive, usedMats: [...mats].sort(), hdris: Object.keys(manifest.hdris), sky: Object.keys(manifest.sky) };
}

describe('art library', () => {
  const u = usage();
  it('contains every model the levels place, with the named variants', () => {
    expect(u.missing).toEqual([]);
    expect(u.badParts).toEqual([]);
  });
  it('contains a scanned texture set for every textured surface', () => {
    expect(u.unresolved).toEqual([]);
  });
  it('leaves no sphere or cone stand-ins in the playable rooms', () => {
    expect(u.primitive).toEqual([]);
  });
  it('can report what is used (ART_USAGE_OUT=<file> writes the report)', async () => {
    const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
    if (env.ART_USAGE_OUT) {
      const fs = (await import('node:fs' as string)) as { writeFileSync(p: string, s: string): void };
      fs.writeFileSync(env.ART_USAGE_OUT, JSON.stringify(u, null, 1));
    }
    expect(Object.keys(u.models).length).toBeGreaterThan(20);
  });
});

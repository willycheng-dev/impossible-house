import * as THREE from 'three';
import { DOOR_H, DOOR_W, HALF_PI } from '../core/math';
import type { World } from '../core/world';
import type { GameView } from '../render/view';

/**
 * Developer diagnostics (off by default; F3 in dev or with ?bridge=1):
 * collider boxes, door openings and normals, room id, pairings, camera
 * position and whole-frame portal pass statistics.
 */
export class Diagnostics {
  enabled = false;
  private built = false;
  private readonly roots: THREE.Object3D[] = [];
  private readonly box: HTMLElement;
  private times: number[] = [];

  constructor(private readonly world: World, private readonly view: GameView, parent: HTMLElement) {
    this.box = document.createElement('div');
    this.box.id = 'diag'; this.box.className = 'hidden';
    parent.append(this.box);
  }

  private build(): void {
    this.built = true;
    const lib = this.view.mats;
    const colMat = lib.register(new THREE.LineBasicMaterial({ color: 0x2f7fd0 }));
    const glassMat = lib.register(new THREE.LineBasicMaterial({ color: 0x35b0a0 }));
    const doorMat = lib.register(new THREE.LineBasicMaterial({ color: 0xe0563a }));
    for (const room of this.world.def.rooms) {
      const root = new THREE.Group();
      for (const c of room.colliders) {
        const g = new THREE.BoxGeometry(c.max.x - c.min.x, c.max.y - c.min.y, c.max.z - c.min.z);
        const l = new THREE.LineSegments(new THREE.EdgesGeometry(g), c.kind === 'glass' ? glassMat : colMat);
        l.position.set((c.min.x + c.max.x) / 2, (c.min.y + c.max.y) / 2, (c.min.z + c.max.z) / 2);
        root.add(l); g.dispose();
      }
      for (const e of this.world.endpointsByRoom.get(room.id)!) {
        const w = DOOR_W / 2, pts = [[-w, 0], [w, 0], [w, DOOR_H], [-w, DOOR_H], [-w, 0]].map(([x, y]) => new THREE.Vector3(x, y, 0.01));
        const frame = new THREE.Group();
        frame.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), doorMat));
        // Normal arrow: points into the owning room (+Z local = positive signed distance).
        frame.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1.1, 0), new THREE.Vector3(0, 1.1, 0.7), new THREE.Vector3(0.08, 1.1, 0.58), new THREE.Vector3(0, 1.1, 0.7), new THREE.Vector3(-0.08, 1.1, 0.58)]), doorMat));
        frame.position.set(e.pos.x, e.pos.y, e.pos.z); frame.rotation.y = e.q * HALF_PI;
        root.add(frame);
      }
      root.visible = false;
      this.view.groups.get(room.id)!.add(root);
      root.updateMatrixWorld(true);
      this.roots.push(root);
    }
  }

  toggle(on = !this.enabled): void {
    this.enabled = on;
    if (on && !this.built) this.build();
    for (const r of this.roots) r.visible = on;
    this.box.classList.toggle('hidden', !on);
  }

  frame(ms: number): void {
    if (!this.enabled) return;
    this.times.push(ms); if (this.times.length > 120) this.times.shift();
    const w = this.world, p = w.player, s = this.view.portals.stats, q = this.view.quality;
    const sorted = [...this.times].sort((a, b) => a - b), med = sorted[sorted.length >> 1] ?? 0, p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const pairs = w.endpointsByRoom.get(p.room)!.map((e) => `  ${e.id} ${w.pair.has(e.id) ? '<-> ' + w.pair.get(e.id) : '(closed)'}`).join('\n');
    const r = this.view.renderer;
    this.box.textContent =
      `room ${p.room}  tick ${w.tick}\npos ${p.pos.x.toFixed(2)} ${p.pos.y.toFixed(2)} ${p.pos.z.toFixed(2)}  yaw ${(p.yaw * 57.3).toFixed(0)} pitch ${(p.pitch * 57.3).toFixed(0)}\n` +
      `frame ${med.toFixed(1)} ms median  ${p95.toFixed(1)} ms p95\n` +
      `portal passes ${s.passes}  haze ${s.hazed}  culled ${s.culled}  draw calls ${s.calls}  tris ${s.triangles}\n` +
      `quality ${q.mode} scale ${q.scale.toFixed(2)} dpr ${q.pixelRatio} depth ${q.depth}  buffer ${r.domElement.width}x${r.domElement.height}\n` +
      `mem geo ${r.info.memory.geometries} tex ${r.info.memory.textures}  pairing v${w.pairVersion}\n${pairs}`;
  }
}

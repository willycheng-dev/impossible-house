import * as THREE from 'three';
import { supportUnder } from '../core/carry';
import { DOOR_H, DOOR_W, HALF_PI, toLocal, vlerp, xfBetween, xfPoint } from '../core/math';
import { controllerLocked } from '../core/routing';
import { BOX_HALF, type EndpointDef, type Lang, type SymbolId } from '../core/types';
import { SOCKET_H, type World } from '../core/world';
import type { MaterialLib } from './materials';
import { LAYER_TRANSPARENT } from './roomMesh';
import { drawSymbol } from './symbols';

const FONT = '"Avenir Next", "Segoe UI", "Helvetica Neue", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
const INK = '#3a2f22', CREAM = '#f3ead8', BRASS = '#b78d3f';

function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture } {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return { c, ctx: c.getContext('2d')!, tex };
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight = 600): void {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${FONT}`; s -= 2; } while (ctx.measureText(text).width > maxW && s > 12);
}

interface Plaque { e: EndpointDef; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; key: string }
interface KnobVis { id: string; root: THREE.Group; dial: THREE.Group; ring: THREE.MeshStandardMaterial; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; key: string; angle: number }
interface SocketVis { id: string; pins: THREE.Group; glow: THREE.MeshStandardMaterial; band: THREE.MeshStandardMaterial; t: number }
interface BoxVis { id: string; main: THREE.Mesh; ghost: THREE.Mesh; mainMat: THREE.MeshStandardMaterial; ghostMat: THREE.MeshStandardMaterial; blob: THREE.Mesh; room: string; pos: THREE.Vector3; scale: number }
interface ShutterVis { e: EndpointDef; l: THREE.Object3D; r: THREE.Object3D }
interface GateVis { id: string; root: THREE.Group; h: number }

const FAR_PLANE = () => new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);

/** Dynamic visuals. All of it is presentation: positions come from the world every frame. */
export class Props {
  lang: Lang = 'en';
  private readonly dyn = new Map<string, THREE.Group>();
  private readonly plaques: Plaque[] = [];
  private readonly knobs: KnobVis[] = [];
  private readonly sockets: SocketVis[] = [];
  private readonly boxes: BoxVis[] = [];
  private readonly shutters: ShutterVis[] = [];
  private readonly gates: GateVis[] = [];
  private readonly preview: THREE.Mesh;
  private readonly previewMat: THREE.MeshBasicMaterial;
  private pendulum: THREE.Group | null = null;
  private mobile: THREE.Group | null = null;
  private lastTime = 0;

  constructor(private readonly world: World, lib: MaterialLib, groups: Map<string, THREE.Group>) {
    for (const [id, g] of groups) { const d = new THREE.Group(); d.name = id + ':dyn'; g.add(d); this.dyn.set(id, d); }
    const std = (o: THREE.MeshStandardMaterialParameters) => lib.register(new THREE.MeshStandardMaterial({ roughness: 0.8, ...o }));

    // ---- door signs and shutters
    const leafGeo = new THREE.BoxGeometry(DOOR_W / 2 + 0.01, DOOR_H, 0.045);
    const stripGeo = new THREE.BoxGeometry(0.03, DOOR_H - 0.3, 0.05);
    for (const e of world.endpoints.values()) {
      const root = this.frameGroup(e);
      const { ctx, tex } = makeCanvas(512, 200);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.24), std({ map: tex, roughness: 0.7 }));
      sign.position.set(0, DOOR_H + 0.34, 0.12 + 0.022);
      root.add(sign);
      this.plaques.push({ e, ctx, tex, key: '' });
      if (e.controlled) {
        const mk = (sx: number) => {
          const g = new THREE.Group();
          g.add(new THREE.Mesh(leafGeo, lib.get('woodDark')));
          const s = new THREE.Mesh(stripGeo, lib.get('brass')); s.position.x = -sx * (DOOR_W / 4 - 0.05); g.add(s);
          g.position.set(sx * DOOR_W / 4, DOOR_H / 2, 0.055);
          root.add(g);
          return g;
        };
        this.shutters.push({ e, l: mk(-1), r: mk(1) });
      }
    }

    // ---- routing dials
    for (const c of world.controllers.values()) {
      const root = new THREE.Group();
      root.position.set(c.pos.x, c.pos.y, c.pos.z); root.rotation.y = c.q * HALF_PI;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.78, 0.03), lib.get('wood')); plate.position.z = -0.045; root.add(plate);
      const { ctx, tex } = makeCanvas(512, 300);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.316), std({ map: tex, roughness: 0.7 })); face.position.set(0, 0.2, -0.028); root.add(face);
      const dial = new THREE.Group(); dial.position.set(0, -0.17, 0);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.06, 28), lib.get('brass')); disc.rotation.x = HALF_PI; dial.add(disc);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.05), lib.get('brass')); grip.position.set(0, 0.02, 0.045); dial.add(grip);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.06, 0.054), lib.get('woodDark')); tip.position.set(0, 0.085, 0.046); dial.add(tip);
      root.add(dial);
      const ring = std({ color: 0xc49a4a, metalness: 0.6, roughness: 0.4, emissive: 0xffc46b, emissiveIntensity: 0 });
      const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.014, 8, 36), ring); ringMesh.position.set(0, -0.17, -0.028); root.add(ringMesh);
      this.dyn.get(c.room)!.add(root);
      this.knobs.push({ id: c.id, root, dial, ring, ctx, tex, key: '', angle: 0 });
    }

    // ---- pedestals
    const symbolTex = (sym: SymbolId) => {
      const { ctx, tex } = makeCanvas(128, 128);
      ctx.fillStyle = '#6b655a'; ctx.fillRect(0, 0, 128, 128);
      drawSymbol(ctx, sym, 64, 64, 96, '#ffffff');
      tex.needsUpdate = true;
      return tex;
    };
    for (const s of world.socketDefs.values()) {
      const root = new THREE.Group(); root.position.set(s.pos.x, s.pos.y, s.pos.z);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.64, SOCKET_H - 0.03, 0.64), lib.get('stone')); body.position.y = (SOCKET_H - 0.03) / 2; root.add(body);
      const band = std({ color: 0xc49a4a, metalness: 0.8, roughness: 0.4, emissive: 0xffc98a, emissiveIntensity: 0 });
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.03, 0.68), band); top.position.y = SOCKET_H - 0.015; root.add(top);
      const tex = symbolTex(s.symbol);
      const glow = std({ map: tex, emissive: 0xffd9a0, emissiveMap: tex, emissiveIntensity: 0, roughness: 0.6 });
      for (let i = 0; i < 4; i++) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), glow);
        p.rotation.y = i * HALF_PI; p.position.set(Math.sin(i * HALF_PI) * 0.322, 0.28, Math.cos(i * HALF_PI) * 0.322); root.add(p);
      }
      const pins = new THREE.Group();
      for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const pin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.06), lib.get('brass')); pin.position.set(x * 0.235, 0, z * 0.235); pins.add(pin);
      }
      pins.position.y = SOCKET_H - 0.11; root.add(pins);
      this.dyn.get(s.room)!.add(root);
      this.sockets.push({ id: s.id, pins, glow, band, t: 0 });
    }

    // ---- gates
    for (const g of world.gateDefs.values()) {
      const root = new THREE.Group();
      const b = g.box, w = b.max.x - b.min.x, h = b.max.y - b.min.y, zc = (b.min.z + b.max.z) / 2;
      const bar = new THREE.CylinderGeometry(0.016, 0.016, h, 8);
      const n = Math.round(w / 0.13);
      for (let i = 0; i <= n; i++) { const m = new THREE.Mesh(bar, lib.get('brass')); m.position.set(b.min.x + (w * i) / n, b.min.y + h / 2, zc); root.add(m); }
      for (const y of [0.06, h * 0.5, h - 0.05]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.045, 0.05), lib.get('brass')); m.position.set(b.min.x + w / 2, b.min.y + y, zc); root.add(m); }
      this.dyn.get(g.room)!.add(root);
      this.gates.push({ id: g.id, root, h });
    }

    // ---- carryable boxes
    const { ctx: bctx, tex: btex } = makeCanvas(256, 256);
    bctx.fillStyle = '#e7d6b8'; bctx.fillRect(0, 0, 256, 256);
    bctx.strokeStyle = BRASS; bctx.lineWidth = 18; bctx.strokeRect(9, 9, 238, 238);
    bctx.strokeStyle = 'rgba(90,60,30,0.35)'; bctx.lineWidth = 3; bctx.strokeRect(30, 30, 196, 196);
    drawSymbol(bctx, 'cube', 128, 128, 120, '#8a6a34');
    btex.needsUpdate = true;
    const boxGeo = new THREE.BoxGeometry(BOX_HALF * 2, BOX_HALF * 2, BOX_HALF * 2);
    const blobTex = makeCanvas(64, 64);
    const grad = blobTex.ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.6)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    blobTex.ctx.fillStyle = grad; blobTex.ctx.fillRect(0, 0, 64, 64); blobTex.tex.needsUpdate = true;
    const blobGeo = new THREE.PlaneGeometry(0.9, 0.9); blobGeo.rotateX(-HALF_PI);
    for (const d of world.carryDefs.values()) {
      const mk = () => std({ map: btex, roughness: 0.55, emissive: 0xffc46b, emissiveIntensity: 0, clippingPlanes: [FAR_PLANE()] });
      const mainMat = mk(), ghostMat = mk();
      const main = new THREE.Mesh(boxGeo, mainMat), ghost = new THREE.Mesh(boxGeo, ghostMat);
      main.receiveShadow = ghost.receiveShadow = true;
      const blob = new THREE.Mesh(blobGeo, lib.register(new THREE.MeshBasicMaterial({ map: blobTex.tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
      blob.layers.set(LAYER_TRANSPARENT);
      ghost.visible = false;
      this.boxes.push({ id: d.id, main, ghost, mainMat, ghostMat, blob, room: '', pos: new THREE.Vector3(d.pos.x, d.pos.y, d.pos.z), scale: 1 });
    }

    // ---- drop preview ring
    const ringGeo = new THREE.RingGeometry(0.17, 0.235, 32); ringGeo.rotateX(-HALF_PI);
    this.previewMat = lib.register(new THREE.MeshBasicMaterial({ color: 0xfff1cf, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    this.preview = new THREE.Mesh(ringGeo, this.previewMat);
    this.preview.layers.set(LAYER_TRANSPARENT);
    this.preview.visible = false;

    // ---- the hall's shared slow pendulum: proof that upstairs and downstairs are one world
    const hall = this.dyn.get('hall');
    if (hall) {
      const pend = new THREE.Group(); pend.position.set(-1.6, 7.66, -0.5);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 4.0, 6), lib.get('brass')); rod.position.y = -2.0; pend.add(rod);
      const mob = new THREE.Group(); mob.position.y = -4.1;
      const bob = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), lib.get('brass')); mob.add(bob);
      for (const [R, tilt] of [[0.5, 0.5], [0.72, -0.35], [0.95, 0.2]] as const) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.016, 8, 48), lib.get('brass')); ring.rotation.set(HALF_PI + tilt, 0, tilt * 0.6); mob.add(ring);
      }
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), lib.get('green')); leaf.position.set(0.95, 0.1, 0); mob.add(leaf);
      pend.add(mob); hall.add(pend);
      this.pendulum = pend; this.mobile = mob;
    }
  }

  private frameGroup(e: EndpointDef): THREE.Group {
    const g = new THREE.Group();
    g.position.set(e.pos.x, e.pos.y, e.pos.z); g.rotation.y = e.q * HALF_PI;
    this.dyn.get(e.room)!.add(g);
    return g;
  }

  setDynamicVisible(v: boolean): void { for (const d of this.dyn.values()) d.visible = v; }

  /** What a door sign should say right now. */
  private signFor(e: EndpointDef): { symbol: SymbolId; text: string } {
    const w = this.world;
    if (!w.pair.has(e.id)) return { symbol: 'closed', text: this.lang === 'zh' ? '關閉' : 'Closed' };
    const owner = w.ownerOf.get(e.id);
    if (owner) {
      const c = w.controllers.get(owner)!, hub = c.modes.filter((m) => m.pairs.some((p) => p.includes(e.id))).length > 1;
      if (hub) { const m = c.modes.find((x) => x.id === w.ctrl.get(owner)!.mode)!; return { symbol: m.symbol, text: m.label[this.lang] }; }
    }
    return { symbol: e.symbol, text: e.label[this.lang] };
  }

  private drawPlaque(p: Plaque): void {
    const s = this.signFor(p.e), key = s.symbol + s.text;
    if (key === p.key) return;
    p.key = key;
    const ctx = p.ctx;
    ctx.fillStyle = CREAM; ctx.fillRect(0, 0, 512, 200);
    ctx.strokeStyle = BRASS; ctx.lineWidth = 8; ctx.strokeRect(6, 6, 500, 188);
    drawSymbol(ctx, s.symbol, 96, 100, 120, INK);
    ctx.fillStyle = INK; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    fitText(ctx, s.text, 320, 62);
    ctx.fillText(s.text, 176, 104);
    p.tex.needsUpdate = true;
  }

  private drawKnob(k: KnobVis): void {
    const w = this.world, c = w.controllers.get(k.id)!, st = w.ctrl.get(k.id)!, locked = controllerLocked(w, k.id) && st.mode === c.initial;
    const key = st.mode + this.lang + locked;
    if (key === k.key) return;
    k.key = key;
    const ctx = k.ctx;
    ctx.fillStyle = CREAM; ctx.fillRect(0, 0, 512, 300);
    ctx.strokeStyle = BRASS; ctx.lineWidth = 8; ctx.strokeRect(6, 6, 500, 288);
    c.modes.forEach((m, i) => {
      const cx = i === 0 ? 132 : 380, on = m.id === st.mode;
      ctx.beginPath(); ctx.arc(cx, 118, 84, 0, Math.PI * 2);
      if (on) { ctx.fillStyle = BRASS; ctx.fill(); } else { ctx.strokeStyle = 'rgba(58,47,34,0.45)'; ctx.lineWidth = 5; ctx.stroke(); }
      drawSymbol(ctx, m.symbol, cx, 118, 118, on ? '#fff8e8' : (locked ? 'rgba(58,47,34,0.3)' : INK));
      ctx.fillStyle = locked && !on ? 'rgba(58,47,34,0.4)' : INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      fitText(ctx, m.label[this.lang], 236, 36, on ? 700 : 500);
      ctx.fillText(m.label[this.lang], cx, 250);
    });
    k.tex.needsUpdate = true;
  }

  /** Per-frame update from world state. */
  update(alpha: number, time: number): void {
    const w = this.world, dt = Math.min(0.1, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.2), focus = w.focus;
    for (const p of this.plaques) this.drawPlaque(p);

    for (const s of this.shutters) {
      const v = w.shutter.get(s.e.id) ?? 0, off = (DOOR_W / 2) * (1 - v);
      s.l.position.x = -DOOR_W / 4 - off; s.r.position.x = DOOR_W / 4 + off;
      s.l.visible = s.r.visible = v > 0.01;
    }

    for (const k of this.knobs) {
      this.drawKnob(k);
      const c = w.controllers.get(k.id)!, st = w.ctrl.get(k.id)!;
      const shown = st.phase === 'closing' && st.pending ? st.pending : st.mode;
      const target = c.modes.findIndex((m) => m.id === shown) === 0 ? 0.75 : -0.75;
      k.angle += (target - k.angle) * Math.min(1, dt * 12);
      k.dial.rotation.z = k.angle;
      const locked = controllerLocked(w, k.id), focused = focus.kind === 'knob' && focus.id === k.id;
      const invite = c.id === 'home' && !locked ? 0.9 + pulse * 0.9 : 0;
      k.ring.emissiveIntensity = focused && !locked ? 1.1 + pulse * 0.9 : invite;
    }

    for (const s of this.sockets) {
      const on = w.latched.get(s.id) === true;
      s.t += ((on ? 1 : 0) - s.t) * Math.min(1, dt * 5);
      s.pins.position.y = SOCKET_H - 0.11 + s.t * 0.17;
      const focused = focus.kind === 'dock' && focus.socket === s.id;
      s.glow.emissiveIntensity = s.t * 1.6;
      s.band.emissiveIntensity = s.t * 0.9 + (focused ? 0.5 + pulse * 0.6 : 0);
    }

    for (const g of this.gates) g.root.position.y = -(w.gateOpen.get(g.id) ?? 0) * (g.h + 0.12);

    for (const b of this.boxes) {
      const st = w.boxes.get(b.id)!;
      const target = vlerp(st.prevPos, st.pos, alpha);
      if (b.room !== st.room) {
        // Changed rooms: carry the smoothed visual position through the same portal transform.
        let moved = false;
        if (b.room) for (const e of w.endpointsByRoom.get(b.room)!) {
          const o = w.pairedOf(e.id);
          if (!o || w.endpoints.get(o)!.room !== st.room) continue;
          const p = xfPoint(xfBetween(e, w.endpoints.get(o)!), b.pos);
          if (Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z) < 1.2) { b.pos.set(p.x, p.y, p.z); moved = true; break; }
        }
        if (!moved) b.pos.set(target.x, target.y, target.z);
        b.room = st.room;
        this.dyn.get(st.room)!.add(b.main, b.blob);
      }
      // Latching and recovery glide; ordinary motion follows the simulation exactly.
      if (st.phase === 'latched') b.pos.lerp(new THREE.Vector3(target.x, target.y, target.z), Math.min(1, dt * 9));
      else b.pos.set(target.x, target.y, target.z);
      const wantScale = st.phase === 'recovering' ? 0.02 : 1;
      b.scale += (wantScale - b.scale) * Math.min(1, dt * 8);
      b.main.position.copy(b.pos); b.main.scale.setScalar(b.scale);
      b.mainMat.emissiveIntensity = focus.kind === 'pickup' && focus.id === b.id ? 0.18 + pulse * 0.22 : 0;
      b.ghostMat.emissiveIntensity = b.mainMat.emissiveIntensity;

      // Straddling a passable doorway: show the far half in the partner room, each half clipped at its door plane.
      let straddle: EndpointDef | null = null;
      if (st.phase !== 'recovering') for (const e of w.endpointsByRoom.get(st.room)!) {
        if (!w.pair.has(e.id) || w.shutterBlocks(e.id)) continue;
        const l = toLocal(e, b.pos);
        if (l.z < BOX_HALF + 0.01 && l.z > -BOX_HALF && Math.abs(l.x) < DOOR_W / 2 + BOX_HALF && l.y < DOOR_H + BOX_HALF) { straddle = e; break; }
      }
      const setPlane = (pl: THREE.Plane, e: EndpointDef) => {
        const n = [[0, 1], [1, 0], [0, -1], [-1, 0]][e.q]!;
        pl.normal.set(n[0]!, 0, n[1]!); pl.constant = -(n[0]! * e.pos.x + n[1]! * e.pos.z) + 0.001;
      };
      if (straddle) {
        const o = w.endpoints.get(w.pair.get(straddle.id)!)!;
        const gp = xfPoint(xfBetween(straddle, o), b.pos);
        setPlane(b.mainMat.clippingPlanes![0]!, straddle);
        setPlane(b.ghostMat.clippingPlanes![0]!, o);
        if (b.ghost.parent !== this.dyn.get(o.room)) this.dyn.get(o.room)!.add(b.ghost);
        b.ghost.position.set(gp.x, gp.y, gp.z); b.ghost.scale.setScalar(b.scale); b.ghost.visible = true;
      } else {
        b.mainMat.clippingPlanes![0]!.set(new THREE.Vector3(0, 1, 0), 1e6);
        b.ghost.visible = false;
      }

      // Soft contact shadow on whatever is underneath.
      const top = supportUnder(w, { ...st, pos: { x: b.pos.x, y: b.pos.y, z: b.pos.z } });
      const height = b.pos.y - BOX_HALF - top;
      b.blob.visible = Number.isFinite(top) && height < 2.5 && st.phase !== 'recovering';
      if (b.blob.visible) {
        b.blob.position.set(b.pos.x, top + 0.012, b.pos.z);
        (b.blob.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - height / 2.5);
        const s = 1 + height * 0.35; b.blob.scale.set(s, 1, s);
      }
    }

    const pv = w.dropPreview;
    this.preview.visible = !!pv && Number.isFinite(pv.pos.y);
    if (pv && this.preview.visible) {
      const d = this.dyn.get(pv.room)!;
      if (this.preview.parent !== d) d.add(this.preview);
      this.preview.position.set(pv.pos.x, pv.pos.y + 0.016, pv.pos.z);
      this.previewMat.color.setHex(pv.valid ? 0xfff1cf : 0xd9634a);
      this.previewMat.opacity = pv.valid ? 0.6 + pulse * 0.3 : 0.9;
    }

    if (this.pendulum && this.mobile) {
      const t = w.tick / 60;                      // simulation time: every view of the hall agrees
      this.pendulum.rotation.z = Math.sin(t * 0.85) * 0.16;
      this.pendulum.rotation.x = Math.sin(t * 0.6 + 1) * 0.05;
      this.mobile.rotation.y = t * 0.35;
    }
    for (const d of this.dyn.values()) d.updateMatrixWorld(true);
  }
}

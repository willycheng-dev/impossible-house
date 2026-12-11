import * as THREE from 'three';
import { supportUnder } from '../core/carry';
import { DOOR_H, DOOR_W, HALF_PI, toLocal, vlerp, xfBetween, xfPoint } from '../core/math';
import { controllerLocked } from '../core/routing';
import { BOX_HALF, type EndpointDef, type Lang, type SymbolId } from '../core/types';
import { SOCKET_H, type World } from '../core/world';
import type { MaterialLib } from './materials';
import { LAYER_TRANSPARENT } from './roomMesh';
import { Soup, bevelBox, lathe, prism, sweep, tube, type P3, type Pt2 } from './geo';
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
interface BoxVis { id: string; main: THREE.Group; ghost: THREE.Group; mainMats: THREE.MeshStandardMaterial[]; ghostMats: THREE.MeshStandardMaterial[]; mainPlane: THREE.Plane; ghostPlane: THREE.Plane; blob: THREE.Mesh; room: string; pos: THREE.Vector3; scale: number }
interface ShutterVis { e: EndpointDef; l: THREE.Object3D; r: THREE.Object3D }
interface GateVis { id: string; root: THREE.Group; h: number }

const FAR_PLANE = () => new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);
const P = (x: number, y: number, z: number): P3 => ({ x, y, z });
const UPV = P(0, 1, 0), FRONT = P(0, 0, 1);
/** Closed square path whose left-of-travel side faces outward (for mouldings that wrap a block). */
const ring4 = (x0: number, x1: number, y: number, z0: number, z1: number): P3[] => [P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)];
/** A small domed screw or rivet head lying in the XY plane, facing +Z. */
function rivet(s: Soup, x: number, y: number, z: number, r: number): void {
  const t = new Soup();
  lathe(t, P(0, 0, 0), [[r, 0], [r, r * 0.25], [r * 0.72, r * 0.6], [r * 0.3, r * 0.78], [0, r * 0.8]], 8, { capBottom: false });
  // lathe turns about Y; lay it over so the dome points along +Z
  for (let i = 0; i < t.pos.length; i += 9) {
    const v = (k: number) => P(x + t.pos[i + k * 3]!, y - t.pos[i + k * 3 + 2]!, z + t.pos[i + k * 3 + 1]!);
    const n = (k: number) => P(t.nor[i + k * 3]!, -t.nor[i + k * 3 + 2]!, t.nor[i + k * 3 + 1]!);
    s.tri(v(0), v(1), v(2), n(0), n(1), n(2));
  }
}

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

    const tile = (id: Parameters<MaterialLib['get']>[0]) => lib.tileOf(id);

    // ---- door signs and shutters
    // A sliding door leaf: stiles and rails around two fielded panels, with a brass pull on the meeting edge.
    const leafParts = (sx: number): { wood: THREE.BufferGeometry; brass: THREE.BufferGeometry } => {
      const hw = DOOR_W / 4 + 0.005, hh = DOOR_H / 2, d = 0.0225, st = 0.095;
      const wood = new Soup(), brass = new Soup();
      bevelBox(wood, P(-hw, -hh, -d), P(-hw + st, hh, d), 0.004); bevelBox(wood, P(hw - st, -hh, -d), P(hw, hh, d), 0.004);
      const rails: [number, number][] = [[-hh, -hh + 0.2], [-0.2, -0.07], [hh - 0.115, hh]];
      for (const [y0, y1] of rails) bevelBox(wood, P(-hw + st - 0.002, y0, -d + 0.001), P(hw - st + 0.002, y1, d - 0.001), 0.004);
      for (const [y0, y1] of [[-hh + 0.2, -0.2], [-0.07, hh - 0.115]] as const) {
        // sunk panel, bolection bead and a raised field on both faces
        bevelBox(wood, P(-hw + st - 0.002, y0 - 0.002, -0.008), P(hw - st + 0.002, y1 + 0.002, 0.008), 0);
        for (const f of [-1, 1]) {
          const z = f * 0.008, x0 = -hw + st, x1 = hw - st;
          const loop = f > 0 ? [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)] : [P(x0, y0, z), P(x0, y1, z), P(x1, y1, z), P(x1, y0, z)];
          sweep(wood, loop, P(0, 0, f), [[0, 0], [0, 0.0145], [0.008, 0.0145], [0.014, 0.009], [0.02, 0.004], [0.02, 0]], { closed: true });
          bevelBox(wood, P(x0 + 0.045, y0 + 0.045, f > 0 ? 0.004 : -0.016), P(x1 - 0.045, y1 - 0.045, f > 0 ? 0.016 : -0.004), 0.008);
        }
      }
      // pull: a brass bar on two turned standoffs, and a narrow edge plate
      const px = -sx * (hw - st / 2), pz = d + 0.034;
      tube(brass, [P(px, -0.2, pz), P(px, 0.2, pz)], 0.011, 10);
      for (const y of [-0.15, 0.15]) { tube(brass, [P(px, y, d), P(px, y, pz)], 0.008, 8); bevelBox(brass, P(px - 0.02, y - 0.02, d), P(px + 0.02, y + 0.02, d + 0.004), 0.002); }
      bevelBox(brass, P(-sx * hw - 0.003, -hh + 0.02, -d - 0.001), P(-sx * hw + 0.003, hh - 0.02, d + 0.001), 0.001);
      bevelBox(brass, P(-hw + 0.004, -hh, d), P(hw - 0.004, -hh + 0.11, d + 0.003), 0.0015);   // kick plate
      for (const x of [-hw + 0.03, hw - 0.03]) rivet(brass, x, -hh + 0.055, d + 0.003, 0.006);
      return { wood: wood.build(tile('woodDark')), brass: brass.build(0) };
    };
    const leafGeo = { '-1': leafParts(-1), '1': leafParts(1) };
    for (const e of world.endpoints.values()) {
      const root = this.frameGroup(e);
      const { ctx, tex } = makeCanvas(512, 200);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.24), std({ map: tex, roughness: 0.7 }));
      sign.position.set(0, DOOR_H + 0.34, 0.12 + 0.022);
      root.add(sign);
      this.plaques.push({ e, ctx, tex, key: '' });
      if (e.controlled) {
        const mk = (sx: -1 | 1) => {
          const g = new THREE.Group(), geo = leafGeo[sx];
          const w = new THREE.Mesh(geo.wood, lib.get('woodDark')), br = new THREE.Mesh(geo.brass, lib.get('brass'));
          w.receiveShadow = true;
          g.add(w, br);
          g.position.set(sx * DOOR_W / 4, DOOR_H / 2, 0.055);
          root.add(g);
          return g;
        };
        this.shutters.push({ e, l: mk(-1), r: mk(1) });
      }
    }

    // ---- routing dials: an oak backboard with a framed label, a brass escutcheon and a turned pointer knob
    const board = new Soup(), boardBrass = new Soup();
    bevelBox(board, P(-0.3, -0.39, -0.06), P(0.3, 0.39, -0.03), 0.007);
    sweep(board, [P(-0.3, -0.39, -0.03), P(0.3, -0.39, -0.03), P(0.3, 0.39, -0.03), P(-0.3, 0.39, -0.03)], FRONT, [[0, 0], [0, 0.006], [0.006, 0.011], [0.014, 0.011], [0.02, 0.006], [0.024, 0]], { closed: true });
    sweep(boardBrass, [P(-0.278, 0.036, -0.03), P(0.278, 0.036, -0.03), P(0.278, 0.364, -0.03), P(-0.278, 0.364, -0.03)], FRONT, [[0, 0], [0, 0.007], [0.004, 0.01], [0.008, 0.007], [0.008, 0.003], [0.012, 0]], { closed: true });
    for (const [x, y] of [[-0.262, -0.352], [0.262, -0.352], [-0.262, 0.012], [0.262, 0.012]] as const) rivet(boardBrass, x, y, -0.03, 0.009);
    const boardGeo = board.build(tile('wood')), boardBrassGeo = boardBrass.build(0);
    // lathe-turned pieces are made about Y and laid over to face the room
    const turned = (profile: Pt2[], segs: number, z: number): THREE.BufferGeometry => {
      const t = new Soup(); lathe(t, P(0, 0, 0), profile, segs);
      const g = t.build(0); g.rotateX(HALF_PI); g.translate(0, 0, z); return g;
    };
    const roseGeo = turned([[0.168, 0], [0.168, 0.004], [0.16, 0.009], [0.146, 0.009], [0.14, 0.005], [0.132, 0.005], [0.126, 0.009], [0, 0.009]], 48, -0.03);
    const knobGeo = turned([[0.118, 0], [0.124, 0.006], [0.126, 0.022], [0.122, 0.034], [0.108, 0.043], [0.086, 0.047], [0.07, 0.044], [0.058, 0.05], [0.03, 0.055], [0, 0.056]], 40, -0.03);
    const ptr = new Soup(), ptrTip = new Soup();
    prism(ptr, [P(-0.024, -0.075, 0.05), P(0.024, -0.075, 0.05), P(0.03, 0.02, 0.05), P(0.017, 0.105, 0.05), P(-0.017, 0.105, 0.05), P(-0.03, 0.02, 0.05)], FRONT, 0.03);
    prism(ptrTip, [P(-0.011, 0.045, 0.053), P(0.011, 0.045, 0.053), P(0, 0.098, 0.053)], FRONT, 0.004);
    const ptrGeo = ptr.build(0), ptrTipGeo = ptrTip.build(tile('woodDark'));
    for (const c of world.controllers.values()) {
      const root = new THREE.Group();
      root.position.set(c.pos.x, c.pos.y, c.pos.z); root.rotation.y = c.q * HALF_PI;
      root.add(new THREE.Mesh(boardGeo, lib.get('wood')), new THREE.Mesh(boardBrassGeo, lib.get('brass')));
      const { ctx, tex } = makeCanvas(512, 300);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.316), std({ map: tex, roughness: 0.7 })); face.position.set(0, 0.2, -0.028); root.add(face);
      const rose = new THREE.Mesh(roseGeo, lib.get('brass')); rose.position.set(0, -0.17, 0); root.add(rose);
      const dial = new THREE.Group(); dial.position.set(0, -0.17, 0);
      dial.add(new THREE.Mesh(knobGeo, lib.get('brass')), new THREE.Mesh(ptrGeo, lib.get('brass')), new THREE.Mesh(ptrTipGeo, lib.get('woodDark')));
      root.add(dial);
      const ring = std({ color: 0xc49a4a, metalness: 0.6, roughness: 0.4, emissive: 0xffc46b, emissiveIntensity: 0 });
      const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 10, 48), ring); ringMesh.position.set(0, -0.17, -0.02); root.add(ringMesh);
      this.dyn.get(c.room)!.add(root);
      this.knobs.push({ id: c.id, root, dial, ring, ctx, tex, key: '', angle: 0 });
    }

    // ---- pedestals: a dressed-stone die on a moulded base, a brass-banded top and four locking pins
    const symbolTex = (sym: SymbolId) => {
      const { ctx, tex } = makeCanvas(128, 128);
      ctx.fillStyle = '#6b655a'; ctx.fillRect(0, 0, 128, 128);
      drawSymbol(ctx, sym, 64, 64, 96, '#ffffff');
      tex.needsUpdate = true;
      return tex;
    };
    const H = SOCKET_H, ped = new Soup(), pedBrass = new Soup(), pedTop = new Soup(), pinS = new Soup();
    bevelBox(ped, P(-0.34, 0, -0.34), P(0.34, 0.07, 0.34), 0.008);
    sweep(ped, ring4(-0.3, 0.3, 0.07, -0.3, 0.3), UPV, [[0.036, 0], [0.036, 0.012], [0.028, 0.024], [0.014, 0.03], [0.01, 0.042], [0, 0.05], [0, 0]], { closed: true });
    bevelBox(ped, P(-0.3, 0.07, -0.3), P(0.3, H - 0.075, 0.3), 0.006);
    sweep(ped, ring4(-0.3, 0.3, H - 0.075, -0.3, 0.3), UPV, [[0, 0], [0, -0.012], [0.008, -0.004], [0.014, 0.012], [0.026, 0.024], [0.03, 0.045], [0, 0.045]], { closed: true });
    // brass frames around the four symbol plaques
    for (let i = 0; i < 4; i++) {
      const s2 = Math.sin(i * HALF_PI), c2 = Math.cos(i * HALF_PI), n = P(s2, 0, c2), r = P(c2, 0, -s2);
      const at = (u: number, y: number): P3 => P(n.x * 0.3 + r.x * u, y, n.z * 0.3 + r.z * u);
      sweep(pedBrass, [at(-0.14, 0.14), at(0.14, 0.14), at(0.14, 0.42), at(-0.14, 0.42)], n, [[0, 0], [0, 0.006], [0.004, 0.009], [0.009, 0.006], [0.012, 0]], { closed: true });
    }
    bevelBox(pedTop, P(-0.34, H - 0.03, -0.34), P(0.34, H, 0.34), 0.006);
    lathe(pinS, P(0, 0, 0), [[0.03, -0.1], [0.03, 0.07], [0.034, 0.075], [0.034, 0.085], [0.026, 0.096], [0.012, 0.102], [0, 0.103]], 14);
    const pedGeo = ped.build(tile('limestone')), pedBrassGeo = pedBrass.build(0), pedTopGeo = pedTop.build(0), pinGeo = pinS.build(0);
    for (const s of world.socketDefs.values()) {
      const root = new THREE.Group(); root.position.set(s.pos.x, s.pos.y, s.pos.z);
      const body = new THREE.Mesh(pedGeo, lib.get('limestone')); body.receiveShadow = true; root.add(body, new THREE.Mesh(pedBrassGeo, lib.get('brass')));
      const band = std({ color: 0xc49a4a, metalness: 0.8, roughness: 0.4, emissive: 0xffc98a, emissiveIntensity: 0 });
      root.add(new THREE.Mesh(pedTopGeo, band));
      const tex = symbolTex(s.symbol);
      const glow = std({ map: tex, emissive: 0xffd9a0, emissiveMap: tex, emissiveIntensity: 0, roughness: 0.6 });
      for (let i = 0; i < 4; i++) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), glow);
        p.rotation.y = i * HALF_PI; p.position.set(Math.sin(i * HALF_PI) * 0.302, 0.28, Math.cos(i * HALF_PI) * 0.302); root.add(p);
      }
      const pins = new THREE.Group();
      for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const pin = new THREE.Mesh(pinGeo, lib.get('brass')); pin.position.set(x * 0.235, 0, z * 0.235); pins.add(pin);
      }
      pins.position.y = H - 0.11; root.add(pins);
      this.dyn.get(s.room)!.add(root);
      this.sockets.push({ id: s.id, pins, glow, band, t: 0 });
    }

    // ---- gates: bronze bars with turned knops between three chamfered rails
    for (const g of world.gateDefs.values()) {
      const root = new THREE.Group();
      const b = g.box, w = b.max.x - b.min.x, h = b.max.y - b.min.y, zc = (b.min.z + b.max.z) / 2;
      const s = new Soup(), n = Math.round(w / 0.13);
      const bar: Pt2[] = [[0.0125, 0], [0.0125, h * 0.3 - 0.03], [0.021, h * 0.3 - 0.012], [0.021, h * 0.3 + 0.012], [0.0125, h * 0.3 + 0.03],
        [0.0125, h * 0.74 - 0.03], [0.021, h * 0.74 - 0.012], [0.021, h * 0.74 + 0.012], [0.0125, h * 0.74 + 0.03], [0.0125, h]];
      for (let i = 0; i <= n; i++) lathe(s, P(b.min.x + (w * i) / n, b.min.y, zc), bar, 8, { capBottom: false, capTop: false });
      for (const y of [0.06, h * 0.5, h - 0.05]) bevelBox(s, P(b.min.x, b.min.y + y - 0.022, zc - 0.022), P(b.max.x, b.min.y + y + 0.022, zc + 0.022), 0.006);
      // lock case and ring pull in the middle of the gate
      bevelBox(s, P(b.min.x + w / 2 - 0.07, b.min.y + h * 0.5 - 0.09, zc - 0.03), P(b.min.x + w / 2 + 0.07, b.min.y + h * 0.5 + 0.09, zc + 0.03), 0.008);
      const mesh = new THREE.Mesh(s.build(0), lib.get('bronze')); root.add(mesh);
      const pull = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.006, 8, 24), lib.get('brass')); pull.position.set(b.min.x + w / 2, b.min.y + h * 0.5 - 0.02, zc + 0.036); root.add(pull);
      this.dyn.get(g.room)!.add(root);
      this.gates.push({ id: g.id, root, h });
    }

    // ---- carryable boxes: an oak cube framed in walnut, with brass corner caps and the cube mark inlaid on every face
    const BH = BOX_HALF, body = new Soup(), frame = new Soup(), caps = new Soup();
    bevelBox(body, P(-BH + 0.012, -BH + 0.012, -BH + 0.012), P(BH - 0.012, BH - 0.012, BH - 0.012), 0.002);
    const fw = 0.05;
    for (const a of [-1, 1]) for (const c of [-1, 1]) {
      const lo = (v: number) => (v < 0 ? -BH : BH - fw), hi = (v: number) => (v < 0 ? -BH + fw : BH);
      bevelBox(frame, P(-BH + fw * 0.5, lo(a), lo(c)), P(BH - fw * 0.5, hi(a), hi(c)), 0.006);
      bevelBox(frame, P(lo(a), -BH + fw * 0.5, lo(c)), P(hi(a), BH - fw * 0.5, hi(c)), 0.006);
      bevelBox(frame, P(lo(a), lo(c), -BH + fw * 0.5), P(hi(a), hi(c), BH - fw * 0.5), 0.006);
    }
    const cw = 0.074, co = 0.0035;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const lo = (v: number) => (v < 0 ? -BH - co : BH - cw), hi = (v: number) => (v < 0 ? -BH + cw : BH + co);
      bevelBox(caps, P(lo(sx), lo(sy), lo(sz)), P(hi(sx), hi(sy), hi(sz)), 0.009);
    }
    // rivets on the +Z face only would look unfinished, so the caps carry a simple chamfer instead and the faces carry the inlay
    const bodyGeo = body.build(tile('wood')), frameGeo = frame.build(tile('woodDark')), capsGeo = caps.build(0);
    const { ctx: bctx, tex: btex } = makeCanvas(256, 256);
    bctx.clearRect(0, 0, 256, 256);
    bctx.strokeStyle = '#ffffff'; bctx.lineWidth = 7; bctx.strokeRect(34, 34, 188, 188);
    drawSymbol(bctx, 'cube', 128, 128, 132, '#ffffff');
    btex.needsUpdate = true;
    const inlayGeo = new THREE.BufferGeometry();
    {
      const one = new THREE.PlaneGeometry((BH - fw) * 2, (BH - fw) * 2), geos: THREE.BufferGeometry[] = [];
      const rots: [number, number][] = [[0, 0], [0, HALF_PI], [0, Math.PI], [0, -HALF_PI], [-HALF_PI, 0], [HALF_PI, 0]];
      const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
      for (const [rx, ry] of rots) {
        const g = one.clone(); g.translate(0, 0, BH - 0.0105); g.rotateX(rx); g.rotateY(ry); geos.push(g);
        const base = pos.length / 3;
        pos.push(...(g.getAttribute('position').array as Float32Array)); nor.push(...(g.getAttribute('normal').array as Float32Array)); uv.push(...(g.getAttribute('uv').array as Float32Array));
        for (const i of g.index!.array as Uint16Array) idx.push(base + i);
      }
      inlayGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); inlayGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); inlayGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); inlayGeo.setIndex(idx);
    }
    const blobTex = makeCanvas(64, 64);
    const grad = blobTex.ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.6)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    blobTex.ctx.fillStyle = grad; blobTex.ctx.fillRect(0, 0, 64, 64); blobTex.tex.needsUpdate = true;
    const blobGeo = new THREE.PlaneGeometry(0.9, 0.9); blobGeo.rotateX(-HALF_PI);
    for (const d of world.carryDefs.values()) {
      const mk = (): { g: THREE.Group; mats: THREE.MeshStandardMaterial[]; plane: THREE.Plane } => {
        const plane = FAR_PLANE(), cp = { clippingPlanes: [plane], emissive: 0xffc46b, emissiveIntensity: 0 };
        const mats = [
          lib.variant('wood', cp), lib.variant('woodDark', cp),
          std({ color: 0xc8a24e, metalness: 0.9, roughness: 0.34, ...cp }),
          std({ color: 0xd2ab55, metalness: 0.9, roughness: 0.3, map: btex, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, ...cp }),
        ];
        const g = new THREE.Group();
        [bodyGeo, frameGeo, capsGeo, inlayGeo].forEach((geo, i) => { const m = new THREE.Mesh(geo, mats[i]); m.receiveShadow = true; g.add(m); });
        return { g, mats, plane };
      };
      const a = mk(), gh = mk();
      const blob = new THREE.Mesh(blobGeo, lib.register(new THREE.MeshBasicMaterial({ map: blobTex.tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
      blob.layers.set(LAYER_TRANSPARENT);
      gh.g.visible = false;
      this.boxes.push({ id: d.id, main: a.g, ghost: gh.g, mainMats: a.mats, ghostMats: gh.mats, mainPlane: a.plane, ghostPlane: gh.plane, blob, room: '', pos: new THREE.Vector3(d.pos.x, d.pos.y, d.pos.z), scale: 1 });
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
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 4.0, 10), lib.get('brass')); rod.position.y = -2.0; pend.add(rod);
      const mob = new THREE.Group(); mob.position.y = -4.1;
      const bobS = new Soup();
      lathe(bobS, P(0, 0, 0), [[0, -0.34], [0.05, -0.27], [0.13, -0.15], [0.185, -0.02], [0.2, 0.06], [0.185, 0.13], [0.13, 0.185], [0.07, 0.2], [0.05, 0.215], [0.05, 0.235], [0.028, 0.25], [0.02, 0.3]], 32);
      mob.add(new THREE.Mesh(bobS.build(0), lib.get('brass')));
      const roseS = new Soup();
      lathe(roseS, P(0, 0, 0), [[0, -0.1], [0.03, -0.09], [0.04, -0.05], [0.1, -0.03], [0.17, -0.012], [0.2, 0]], 32, { capTop: false });
      pend.add(new THREE.Mesh(roseS.build(0), lib.get('brass')));
      for (const [R, tilt] of [[0.5, 0.5], [0.72, -0.35], [0.95, 0.2]] as const) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.014, 10, 72), lib.get('brass')); ring.rotation.set(HALF_PI + tilt, 0, tilt * 0.6); mob.add(ring);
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
      const glow = focus.kind === 'pickup' && focus.id === b.id ? 0.18 + pulse * 0.22 : 0;
      for (const m of b.mainMats) m.emissiveIntensity = glow;
      for (const m of b.ghostMats) m.emissiveIntensity = glow;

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
        setPlane(b.mainPlane, straddle);
        setPlane(b.ghostPlane, o);
        if (b.ghost.parent !== this.dyn.get(o.room)) this.dyn.get(o.room)!.add(b.ghost);
        b.ghost.position.set(gp.x, gp.y, gp.z); b.ghost.scale.setScalar(b.scale); b.ghost.visible = true;
      } else {
        b.mainPlane.set(new THREE.Vector3(0, 1, 0), 1e6);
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

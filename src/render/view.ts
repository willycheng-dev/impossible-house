import * as THREE from 'three';
import { EYE_H, type RoomDef } from '../core/types';
import type { World } from '../core/world';
import { MaterialLib } from './materials';
import { PortalRenderer } from './portalRenderer';
import { Props } from './props';
import { buildRoomMeshes, LAYER_OPAQUE } from './roomMesh';

export type Quality = 'auto' | 'balanced' | 'low';
export interface QualityState { mode: Quality; pixelRatio: number; shadows: boolean; depth: number; passes: number; scale: number }

interface RoomShadow { map: THREE.WebGLRenderTarget | null; matrix: THREE.Matrix4; size: number }

/** Everything that turns world state into pixels. Reads the world; never writes it. */
export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.03, 420);
  readonly mats = new MaterialLib();
  readonly portals: PortalRenderer;
  readonly props: Props;
  readonly groups = new Map<string, THREE.Group>();
  readonly quality: QualityState = { mode: 'auto', pixelRatio: 1, shadows: true, depth: 2, passes: 9, scale: 1 };
  triangles = 0;

  private readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  private readonly fill = new THREE.DirectionalLight(0xdfe8f5, 0.5);
  private readonly hemi = new THREE.HemisphereLight(0xfdf6ea, new THREE.Color(1.5, 1.36, 1.12), 0.6);
  private readonly shadows = new Map<string, RoomShadow>();
  private currentLit = '';
  private readonly envTex: THREE.Texture;
  private frameTimes: number[] = [];
  private lastAdjust = 0;
  private readonly coarse: boolean;

  /** `lean` (Low quality chosen before start-up) creates the drawing surface without multisampling. */
  constructor(readonly canvas: HTMLCanvasElement, readonly world: World, lean = false) {
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.coarse && !lean, stencil: true, powerPreference: 'high-performance' });
    if (!this.renderer.capabilities.isWebGL2) throw new Error('WebGL2 required');
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.localClippingEnabled = true;
    r.info.autoReset = true;

    this.scene.matrixWorldAutoUpdate = false;
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.fill.position.set(-0.4, 0.5, -0.75);
    this.scene.add(this.sun, this.sun.target, this.fill, this.fill.target, this.hemi);
    this.envTex = this.makeEnvironment();
    this.scene.environment = this.envTex;

    for (const room of world.def.rooms) {
      const m = buildRoomMeshes(room, world.endpointsByRoom.get(room.id)!, this.mats);
      this.triangles += m.triangles;
      this.groups.set(room.id, m.group);
      this.scene.add(m.group);
    }
    this.props = new Props(world, this.mats, this.groups);
    this.scene.updateMatrixWorld(true);

    this.portals = new PortalRenderer(r, this.scene, this.groups, world, this.mats);
    this.portals.onRoom = (id) => this.light(id);
    this.camera.rotation.order = 'YXZ';
    this.bakeShadows();
  }

  /** A soft procedural studio environment for image-based ambient light and brass reflections. */
  private makeEnvironment(): THREE.Texture {
    const env = new THREE.Scene();
    const g = new THREE.SphereGeometry(10, 32, 16);
    const pos = g.getAttribute('position'), col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) / 10;
      c.setRGB(1.0, 0.97, 0.92).multiplyScalar(t > 0 ? 0.75 + t * 0.9 : 0.75 + t * 0.4);
      // A warm window-like highlight on one side.
      const d = Math.max(0, pos.getX(i) / 10 * -0.8 + t * 0.4);
      c.multiplyScalar(1 + d * d * 2.2);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    env.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const pm = new THREE.PMREMGenerator(this.renderer);
    const tex = pm.fromScene(env, 0.05).texture;
    pm.dispose(); g.dispose();
    return tex;
  }

  private placeSun(room: RoomDef): number {
    const b = room.bounds;
    const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2;
    const radius = Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 2 + 1.5;
    const s = room.light.sun, len = Math.hypot(s.x, s.y, s.z), d = radius + 20;
    this.sun.target.position.set(cx, cy, cz);
    this.sun.position.set(cx + (s.x / len) * d, cy + (s.y / len) * d, cz + (s.z / len) * d);
    this.sun.target.updateMatrixWorld(true);
    this.sun.updateMatrixWorld(true);
    return radius;
  }

  /** Static sun shadows: one depth map per room, rendered once. Dynamic props use blob shadows instead. */
  bakeShadows(): void {
    for (const s of this.shadows.values()) s.map?.dispose();
    this.shadows.clear();
    if (!this.quality.shadows) { this.sun.castShadow = false; this.currentLit = ''; return; }
    this.sun.castShadow = true;
    const r = this.renderer, dummy = new THREE.PerspectiveCamera();
    const prevTarget = r.getRenderTarget();
    this.props.setDynamicVisible(false);
    let ok = true;
    for (const room of this.world.def.rooms) {
      for (const [id, g] of this.groups) g.visible = id === room.id;
      const radius = this.placeSun(room);
      // About 1.5-2 cm per texel in every room; phones get half that in the two big spaces.
      const size = radius > 9 ? (this.coarse ? 1024 : 2048) : 512;
      const cam = this.sun.shadow.camera;
      cam.left = -radius; cam.right = radius; cam.top = radius; cam.bottom = -radius; cam.near = 1; cam.far = radius * 2 + 40;
      cam.updateProjectionMatrix();
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map = null;
      this.sun.shadow.needsUpdate = true;
      r.shadowMap.needsUpdate = true;
      // The shadow pass runs as part of an ordinary render and only for objects the camera's layers
      // include, so render the room's opaque layer; a one-pixel scissor keeps the colour pass free.
      r.setScissorTest(true); r.setScissor(0, 0, 1, 1);
      dummy.layers.set(LAYER_OPAQUE);
      r.render(this.scene, dummy);
      r.setScissorTest(false);
      if (!this.sun.shadow.map) { ok = false; break; }
      this.shadows.set(room.id, { map: this.sun.shadow.map, matrix: this.sun.shadow.matrix.clone(), size });
    }
    r.setRenderTarget(prevTarget);
    this.props.setDynamicVisible(true);
    this.currentLit = '';
    if (!ok) {
      // Could not produce shadow maps on this device: carry on without them rather than show wrong ones.
      for (const s of this.shadows.values()) s.map?.dispose();
      this.shadows.clear();
      this.sun.shadow.map = null; this.sun.castShadow = false; r.shadowMap.needsUpdate = false;
    }
  }

  /** Number of baked per-room shadow maps (diagnostics). */
  get shadowMapCount(): number { let n = 0; for (const s of this.shadows.values()) if (s.map) n++; return n; }

  /** Switch the shared lights (and the baked shadow map) to a room's lighting. Uniform-only; no recompiles. */
  private light(roomId: string): void {
    if (roomId === this.currentLit) return;
    this.currentLit = roomId;
    const room = this.world.rooms.get(roomId)!, L = room.light;
    this.placeSun(room);
    // Without shadow maps every indoor surface would count as sunlit, so the sun is toned down there.
    this.sun.color.setHex(L.sunColor); this.sun.intensity = L.sunIntensity * (!this.sun.castShadow && !room.outdoor ? 0.62 : 1);
    this.fill.intensity = L.fillIntensity;
    this.fill.target.position.copy(this.sun.target.position);
    this.fill.position.copy(this.sun.target.position).add(new THREE.Vector3(-L.sun.z, 0.45, L.sun.x).normalize().multiplyScalar(10));
    this.fill.target.updateMatrixWorld(true); this.fill.updateMatrixWorld(true);
    // Low quality drops image-based light; a little extra sky light keeps rooms equally readable.
    this.hemi.intensity = this.scene.environment ? L.ambient : L.ambient + L.env * 2.6;
    this.scene.environmentIntensity = L.env;
    const sh = this.shadows.get(roomId);
    if (sh && sh.map) {
      this.sun.shadow.map = sh.map;
      this.sun.shadow.matrix.copy(sh.matrix);
      this.sun.shadow.mapSize.set(sh.size, sh.size);
    }
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(this.quality.pixelRatio * this.quality.scale);
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Keep a comfortable horizontal field of view on tall phone screens instead of reusing the landscape numbers.
    const base = 68;
    if (aspect >= 1.2) this.camera.fov = base;
    else {
      const hfov = THREE.MathUtils.degToRad(aspect < 0.8 ? 58 : 66);
      this.camera.fov = Math.min(96, Math.max(base, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect))));
    }
    this.camera.updateProjectionMatrix();
  }

  setQuality(mode: Quality): void {
    const q = this.quality, dpr = Math.min(window.devicePixelRatio || 1, 3);
    const hadShadows = q.shadows;
    q.mode = mode;
    if (mode === 'low') { q.pixelRatio = Math.min(dpr, 1); q.scale = this.coarse ? 0.8 : 1; q.shadows = false; q.depth = 2; q.passes = 5; }
    else if (mode === 'balanced') { q.pixelRatio = Math.min(dpr, this.coarse ? 1.5 : 1.5); q.scale = 1; q.shadows = true; q.depth = 2; q.passes = 8; }
    else { q.pixelRatio = Math.min(dpr, this.coarse ? 1.5 : 2); q.scale = 1; q.shadows = true; q.depth = this.coarse ? 2 : 3; q.passes = this.coarse ? 8 : 12; }
    this.portals.maxDepth = q.depth; this.portals.maxPasses = q.passes;
    this.scene.environment = mode === 'low' ? null : this.envTex;
    this.mats.setAnisotropy(mode === 'low' ? 1 : 4);
    if (hadShadows !== q.shadows || this.shadows.size === 0) this.bakeShadows();
    this.frameTimes = []; this.lastAdjust = performance.now();
    this.resize();
  }

  /**
   * Auto quality: look at the median frame time over a few seconds and move
   * the internal resolution one step at a time, with a dead band so it does
   * not oscillate. Never touches recursion needed for puzzles.
   */
  feedFrameTime(ms: number, now: number): void {
    if (this.quality.mode !== 'auto') return;
    this.frameTimes.push(ms);
    if (now - this.lastAdjust < 3000 || this.frameTimes.length < 90) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b), med = sorted[sorted.length >> 1]!;
    this.frameTimes = []; this.lastAdjust = now;
    const q = this.quality;
    if (med > 24 && q.scale > 0.55) { q.scale = Math.max(0.55, q.scale - 0.15); if (q.scale < 0.75 && q.depth > 2) { q.depth = 2; this.portals.maxDepth = 2; } this.resize(); }
    else if (med < 13.5 && q.scale < 1) { q.scale = Math.min(1, q.scale + 0.15); this.resize(); }
  }

  /** Draw one frame. `alpha` interpolates between the previous and the current simulation tick. */
  render(alpha: number, lookDX: number, lookDY: number, timeSec: number): void {
    const p = this.world.player;
    const x = p.prevPos.x + (p.pos.x - p.prevPos.x) * alpha;
    const y = p.prevPos.y + (p.pos.y - p.prevPos.y) * alpha;
    const z = p.prevPos.z + (p.pos.z - p.prevPos.z) * alpha;
    this.camera.position.set(x, y + EYE_H + p.eyeLag, z);
    // Heading includes look input not yet consumed by a tick, so the view never lags the mouse.
    this.camera.rotation.set(Math.max(-1.45, Math.min(1.45, p.pitch + lookDY)), p.yaw + lookDX, 0);
    this.camera.updateMatrixWorld(true);
    this.props.update(alpha, timeSec);
    this.currentLit = '';
    this.portals.render(p.room, this.camera);
  }

  dispose(): void {
    for (const s of this.shadows.values()) s.map?.dispose();
    this.renderer.dispose();
  }
}

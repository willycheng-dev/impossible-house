import * as THREE from 'three';
import { DOOR_H, DOOR_W, HALF_PI, type V3, segBox, toLocal, toWorld, v3, xfBetween } from '../core/math';
import type { EndpointDef } from '../core/types';
import type { World } from '../core/world';
import type { MaterialLib } from './materials';
import { LAYER_OPAQUE, LAYER_TRANSPARENT } from './roomMesh';

export interface PortalStats { passes: number; calls: number; triangles: number; hazed: number; culled: number }
interface Rect { x0: number; y0: number; x1: number; y1: number }
const FULL: Rect = { x0: -1, y0: -1, x1: 1, y1: 1 };

/**
 * Recursive portal renderer using the stencil buffer.
 *
 * Every room is drawn straight into the canvas with the same camera
 * field of view; a portal is a stencilled, scissored window in which the
 * partner room is drawn with the camera moved through the shared portal
 * transform. The partner door plane becomes that pass's near plane (oblique
 * projection), so nothing behind the door can show and no shader needs a
 * per-pixel discard. There are no intermediate textures, so parallax is
 * exact, colours go through tone mapping exactly once and there is no
 * render target to read while it is being written.
 *
 * Visit order is depth-first: room → (mark window → clear its depth →
 * partner room recursively → seal window) per portal → room's transparent
 * surfaces. Stencil value == recursion level identifies the live window.
 */
export class PortalRenderer {
  maxDepth = 2;
  maxPasses = 9;
  /** Portals covering less than this fraction of the screen are not recursed into. */
  minArea = 0.0006;
  stats: PortalStats = { passes: 0, calls: 0, triangles: 0, hazed: 0, culled: 0 };
  /** Called whenever a room is about to be drawn so lighting can be switched. */
  onRoom: (roomId: string) => void = () => {};
  /** Sky rotation (radians about +Y) for a room, so the panorama's sun sits where that room's sun is. */
  skyYaw: (roomId: string) => number = () => 0;

  private readonly aux = new THREE.Scene();
  private readonly auxCam = new THREE.Camera();
  private readonly volume: THREE.Mesh;
  private readonly front: THREE.Mesh;
  private readonly tri: THREE.Mesh;
  private readonly markMat: THREE.MeshBasicMaterial;
  private readonly sealMat: THREE.MeshBasicMaterial;
  private readonly hazeMat: THREE.MeshBasicMaterial;
  private readonly bgMat: THREE.ShaderMaterial;
  private readonly cleanMat: THREE.ShaderMaterial;
  private readonly cams: THREE.PerspectiveCamera[] = [];
  private readonly size = new THREE.Vector2();
  private readonly base = new THREE.Matrix4();
  private near = 0.03;
  private readonly cp = new THREE.Vector4();
  private readonly cq = new THREE.Vector4();
  private readonly nrm = new THREE.Vector3();
  private readonly vp = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly groups: Map<string, THREE.Object3D>,
    private readonly world: World,
    private readonly mats: MaterialLib,
  ) {
    renderer.autoClear = false;
    this.aux.matrixWorldAutoUpdate = false;

    const vol = new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.1);
    vol.translate(0, DOOR_H / 2, -0.05);
    const st = { stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp } as const;
    this.markMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide, ...st, stencilZPass: THREE.IncrementStencilOp });
    this.sealMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthFunc: THREE.AlwaysDepth, depthWrite: true, side: THREE.DoubleSide, ...st, stencilZPass: THREE.DecrementStencilOp });
    this.hazeMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, ...st, stencilZPass: THREE.KeepStencilOp });
    this.volume = new THREE.Mesh(vol, this.markMat);
    const fr = new THREE.PlaneGeometry(DOOR_W, DOOR_H); fr.translate(0, DOOR_H / 2, 0);
    this.front = new THREE.Mesh(fr, this.sealMat);

    const triGeo = new THREE.BufferGeometry();
    triGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const vs = (z: string) => `void main(){ gl_Position = vec4(position.xy, ${z}, 1.0); }`;
    // Background: the sky panorama looked up per pixel from the view ray (flat room colour until it has loaded).
    // The ray comes from the ordinary projection, which shares its x, y and w rows with the oblique one, so
    // the sky is immune to the skewed far plane of portal passes.
    this.bgMat = new THREE.ShaderMaterial({
      uniforms: {
        color: { value: new THREE.Color() }, sky: { value: null }, useSky: { value: 0 }, yaw: { value: 0 },
        invProj: { value: new THREE.Matrix4() }, camRot: { value: new THREE.Matrix3() },
      },
      vertexShader: 'varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: `uniform vec3 color; uniform sampler2D sky; uniform float useSky; uniform float yaw; uniform mat4 invProj; uniform mat3 camRot; varying vec2 vNdc;
        void main(){
          vec3 c = color;
          if (useSky > 0.5) {
            vec4 v = invProj * vec4(vNdc, 1.0, 1.0);
            vec3 d = normalize(camRot * (v.xyz / v.w));
            float az = atan(d.z, d.x) + yaw;
            vec2 uv = vec2(az * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
            // Explicit gradients: the azimuth wraps, which would otherwise pick the smallest mip along the seam.
            float lod = clamp(log2(max(length(dFdx(d)), length(dFdy(d))) * 652.0), 0.0, 6.0);
            c = textureLod(sky, uv, lod).rgb;
            gl_FragColor = vec4(c, 1.0);
          } else {
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
          }
          #include <colorspace_fragment>
        }`,
      depthFunc: THREE.AlwaysDepth, depthWrite: true, ...st, stencilZPass: THREE.KeepStencilOp,
    });
    this.cleanMat = new THREE.ShaderMaterial({
      vertexShader: vs('-1.0'), fragmentShader: 'void main(){ gl_FragColor = vec4(0.0); }',
      colorWrite: false, depthFunc: THREE.AlwaysDepth, depthWrite: true, ...st, stencilZPass: THREE.DecrementStencilOp,
    });
    this.tri = new THREE.Mesh(triGeo, this.bgMat);
    for (const o of [this.volume, this.front, this.tri]) { o.frustumCulled = false; o.matrixAutoUpdate = false; }
  }

  /** Use an equirectangular sRGB panorama as the background of every room. */
  setSky(tex: THREE.Texture | null): void {
    this.bgMat.uniforms.sky!.value = tex; this.bgMat.uniforms.useSky!.value = tex ? 1 : 0;
  }

  private camAt(level: number): THREE.PerspectiveCamera {
    while (this.cams.length <= level) this.cams.push(new THREE.PerspectiveCamera());
    return this.cams[level]!;
  }

  private draw(mesh: THREE.Mesh, mat: THREE.Material, ref: number, cam: THREE.Camera, e?: EndpointDef): void {
    mesh.material = mat;
    mat.stencilRef = ref;
    if (e) {
      mesh.matrixWorld.makeRotationY(e.q * HALF_PI).setPosition(e.pos.x, e.pos.y, e.pos.z);
    }
    this.aux.children.length = 0;
    this.aux.children.push(mesh);
    this.renderer.render(this.aux, cam);
    this.count();
  }

  private count(): void {
    const i = this.renderer.info.render;
    this.stats.calls += i.calls; this.stats.triangles += i.triangles;
  }

  private showOnly(room: string): void {
    for (const [id, g] of this.groups) g.visible = id === room;
    this.onRoom(room);
  }

  /** Screen-space bounds of an opening (NDC), or null when it cannot be seen from this camera. */
  private openingRect(e: EndpointDef, camPos: V3, parent: Rect): Rect | null {
    const l = toLocal(e, camPos);
    if (l.z <= 1e-4) return null;                                   // behind the door plane: back side
    if (l.z < 0.3 && Math.abs(l.x) < DOOR_W / 2 + 0.25 && l.y > -0.3 && l.y < DOOR_H + 0.3) return parent;   // nose in the doorway
    // Clip the opening quad against the near plane in clip space, then take its bounds.
    let poly: THREE.Vector4[] = [];
    for (const [x, y] of [[-DOOR_W / 2, 0], [DOOR_W / 2, 0], [DOOR_W / 2, DOOR_H], [-DOOR_W / 2, DOOR_H]] as const) {
      const p = toWorld(e, v3(x, y, 0));
      poly.push(new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(this.vp));
    }
    const out: THREE.Vector4[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
      const da = a.w + a.z, db = b.w + b.z;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) out.push(a.clone().lerp(b, da / (da - db)));
    }
    poly = out;
    if (poly.length < 3) return null;
    const r: Rect = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const p of poly) {
      const w = Math.max(p.w, 1e-5), x = p.x / w, y = p.y / w;
      r.x0 = Math.min(r.x0, x); r.x1 = Math.max(r.x1, x); r.y0 = Math.min(r.y0, y); r.y1 = Math.max(r.y1, y);
    }
    r.x0 = Math.max(r.x0, parent.x0); r.y0 = Math.max(r.y0, parent.y0); r.x1 = Math.min(r.x1, parent.x1); r.y1 = Math.min(r.y1, parent.y1);
    return r.x1 - r.x0 > 1e-4 && r.y1 - r.y0 > 1e-4 ? r : null;
  }

  /** Conservative occlusion test: is any sample of the opening visible past the room's opaque structure? */
  private occluded(e: EndpointDef, camPos: V3): boolean {
    const far = toWorld(e, v3(0, DOOR_H / 2, 0.02));
    const region = {
      min: v3(Math.min(camPos.x, far.x) - 1, Math.min(camPos.y, 0) - 1, Math.min(camPos.z, far.z) - 1),
      max: v3(Math.max(camPos.x, far.x) + 1, Math.max(camPos.y, far.y) + 3, Math.max(camPos.z, far.z) + 1),
    };
    const cols = this.world.rooms.get(e.room)!.colliders.filter((c) => c.occluder &&
      c.min.x < region.max.x && c.max.x > region.min.x && c.min.z < region.max.z && c.max.z > region.min.z);
    if (!cols.length) return false;
    for (const x of [-0.52, -0.18, 0.18, 0.52]) for (const y of [0.12, 0.7, 1.3, 1.9, 2.12]) {
      const p = toWorld(e, v3(x, y, 0.03));
      if (!cols.some((c) => segBox(camPos, p, c) >= 0)) return false;
    }
    return true;
  }

  render(room: string, camera: THREE.PerspectiveCamera): void {
    const r = this.renderer;
    this.stats = { passes: 0, calls: 0, triangles: 0, hazed: 0, culled: 0 };
    r.info.autoReset = true;
    r.getSize(this.size);
    r.setScissorTest(false);
    r.clear(true, true, true);
    r.setScissorTest(true);
    this.scissor(FULL);
    this.base.copy(camera.projectionMatrix); this.near = camera.near;
    (this.bgMat.uniforms.invProj!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    this.renderRoom(room, camera, 0, null, FULL);
    r.setScissorTest(false);
  }

  /** Restrict drawing to a portal's screen rectangle (NDC in, padded by two pixels). */
  private scissor(rc: Rect): void {
    const w = this.size.x, h = this.size.y;
    const x0 = Math.max(0, Math.floor((rc.x0 * 0.5 + 0.5) * w) - 2), y0 = Math.max(0, Math.floor((rc.y0 * 0.5 + 0.5) * h) - 2);
    const x1 = Math.min(w, Math.ceil((rc.x1 * 0.5 + 0.5) * w) + 2), y1 = Math.min(h, Math.ceil((rc.y1 * 0.5 + 0.5) * h) + 2);
    this.renderer.setScissor(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
  }

  /**
   * Oblique near plane (Lengyel): replace the near plane of `cam`'s projection with the plane
   * through `point` with world normal `n` (pointing away from the camera, into the visible room).
   * The plane is never taken closer than the ordinary near distance, which keeps depth precision
   * the same as the main view even at the instant the eye passes through a doorway.
   */
  private oblique(cam: THREE.PerspectiveCamera, base: THREE.Matrix4, n: V3, point: V3, near: number): void {
    const vn = this.nrm.set(n.x, n.y, n.z).transformDirection(cam.matrixWorldInverse);
    const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
    const dist = Math.max(n.x * (point.x - cx) + n.y * (point.y - cy) + n.z * (point.z - cz) - 0.002, near);
    const c = this.cp.set(vn.x, vn.y, vn.z, -dist);
    const pm = cam.projectionMatrix.copy(base), e = pm.elements;
    const q = this.cq.set((Math.sign(c.x) + e[8]!) / e[0]!, (Math.sign(c.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!);
    c.multiplyScalar(2 / c.dot(q));
    e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w;
    cam.projectionMatrixInverse.copy(pm).invert();
  }

  private renderRoom(roomId: string, cam: THREE.PerspectiveCamera, level: number, via: string | null, rect: Rect): void {
    const r = this.renderer, w = this.world, room = w.rooms.get(roomId)!;
    this.stats.passes++;
    const enter = () => { this.showOnly(roomId); this.mats.setStencilLevel(level); };
    enter();
    const bu = this.bgMat.uniforms;
    (bu.color!.value as THREE.Color).setHex(room.light.bg);
    bu.yaw!.value = this.skyYaw(roomId);
    (bu.camRot!.value as THREE.Matrix3).setFromMatrix4(cam.matrixWorld);
    this.draw(this.tri, this.bgMat, level, this.auxCam);
    cam.layers.set(LAYER_OPAQUE);
    r.render(this.scene, cam); this.count();

    // Which doors of this room can be seen through?
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const camPos = v3(cam.position.x, cam.position.y, cam.position.z);
    const list: { e: EndpointDef; rect: Rect; area: number }[] = [];
    for (const e of w.endpointsByRoom.get(roomId)!) {
      if (e.id === via || !w.pair.has(e.id)) continue;
      if ((w.shutter.get(e.id) ?? 0) > 0.985) continue;            // shut tight: nothing to see
      const pr = this.openingRect(e, camPos, rect);
      if (!pr) continue;
      if (this.occluded(e, camPos)) { this.stats.culled++; continue; }
      list.push({ e, rect: pr, area: ((pr.x1 - pr.x0) * (pr.y1 - pr.y0)) / 4 });
    }
    list.sort((a, b) => b.area - a.area);

    for (const p of list) {
      const other = w.endpoints.get(w.pair.get(p.e.id)!)!;
      if (level >= this.maxDepth || this.stats.passes >= this.maxPasses || p.area < this.minArea) {
        // Deepest level: a calm, flat tone of the room beyond instead of unbounded recursion.
        this.hazeMat.color.setHex(w.rooms.get(other.room)!.light.bg).multiplyScalar(0.82);
        this.draw(this.volume, this.hazeMat, level, cam, p.e);
        this.stats.hazed++;
        continue;
      }
      // 1. Mark the visible part of the opening: stencil level → level + 1.
      this.draw(this.volume, this.markMat, level, cam, p.e);
      // 2+3. Partner room through the shared transform, clipped at the partner door plane.
      const x = xfBetween(p.e, other);
      const next = this.camAt(level + 1);
      this.m.makeRotationY(x.q * HALF_PI).setPosition(x.t.x, x.t.y, x.t.z).multiply(cam.matrixWorld);
      this.m.decompose(next.position, next.quaternion, next.scale);
      next.updateMatrixWorld(true);
      const n = [v3(0, 0, 1), v3(1, 0, 0), v3(0, 0, -1), v3(-1, 0, 0)][other.q]!;
      this.oblique(next, this.base, n, other.pos, this.near);
      this.scissor(p.rect);
      this.renderRoom(other.room, next, level + 1, other.id, p.rect);
      // 4. Back in this room: seal the window (restore depth to the door plane, stencil back to level).
      enter();
      this.draw(this.front, this.sealMat, level + 1, cam, p.e);
      this.draw(this.tri, this.cleanMat, level + 1, this.auxCam);
      this.scissor(rect);
    }

    cam.layers.set(LAYER_TRANSPARENT);
    r.render(this.scene, cam); this.count();
    cam.layers.set(LAYER_OPAQUE);
  }
}

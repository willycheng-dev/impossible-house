import type { Box3, V3 } from './math';

export type Lang = 'en' | 'zh';
export type L10n = Record<Lang, string>;
export type SymbolId = 'leaf' | 'moon' | 'ripple' | 'sun' | 'home' | 'arch' | 'star' | 'key' | 'closed' | 'cube';

export type MatId =
  | 'plaster' | 'plasterWarm' | 'plasterSage' | 'wood' | 'woodDark' | 'terrazzo' | 'stone' | 'stoneDark'
  | 'brass' | 'green' | 'foliage' | 'foliageDark' | 'grass' | 'roof' | 'white' | 'glass' | 'gravel'
  | 'skyGlow' | 'water' | 'fabric' | 'trunk'
  | 'plasterExt' | 'gardenWall' | 'beam' | 'weathered' | 'parquet' | 'stoneFloor' | 'tileFloor' | 'paving' | 'cobble'
  | 'bronze' | 'iron' | 'limestone' | 'soil' | 'checker' | 'planks' | 'lampGlass' | 'contact' | 'contactLine' | 'shaft';

export type Surface = 'stone' | 'wood' | 'grass' | 'gravel';

export interface Collider extends Box3 {
  /** 'glass' blocks movement and reach but not sight. */
  kind: 'solid' | 'glass';
  surface?: Surface;
  /** Set for colliders that belong to a dynamic entity. */
  ref?: string;
  /** Opaque structure (walls, slabs): hides portals behind it from view. */
  occluder?: boolean;
}

export type Prim =
  | { kind: 'box'; min: V3; max: V3; mat: MatId; shadow?: boolean }
  | { kind: 'cyl'; pos: V3; r: number; rTop?: number; h: number; mat: MatId; segs?: number; shadow?: boolean }
  | { kind: 'sphere'; pos: V3; r: number; mat: MatId; scale?: V3; shadow?: boolean }
  | { kind: 'cone'; pos: V3; r: number; h: number; mat: MatId; shadow?: boolean }
  /** Four-sided hip roof: base w x d centred on pos, apex h above. */
  | { kind: 'pyramid'; pos: V3; w: number; d: number; h: number; mat: MatId }
  | { kind: 'torus'; pos: V3; R: number; r: number; mat: MatId; axis: 'x' | 'y' | 'z' }
  /** Arch infill: rectangle [uc-R,uc+R]x[vTop-R,vTop] minus a half disc, extruded through a wall. */
  | { kind: 'arch'; normal: 'x' | 'z'; n0: number; n1: number; uc: number; vTop: number; R: number; mat: MatId }
  /** Flat extruded emblem of a symbol on a wall. q is the facing quarter (same convention as endpoints). */
  | { kind: 'emblem'; symbol: SymbolId; pos: V3; q: number; size: number; depth: number; mat: MatId }
  /** Symbol inlaid flat on the floor. */
  | { kind: 'inlay'; symbol: SymbolId; pos: V3; size: number; mat: MatId }
  /** Box with chamfered, smooth-shaded edges. */
  | { kind: 'bbox'; min: V3; max: V3; bevel: number; mat: MatId; shadow?: boolean }
  /** Moulding profile [across, along n] swept along a path lying in the plane perpendicular to n (mitred corners). */
  | { kind: 'sweep'; path: V3[]; n: V3; profile: [number, number][]; closed?: boolean; caps?: boolean; mat: MatId; shadow?: boolean }
  /** Turned profile [radius, height] (bottom to top) about a vertical axis through pos. */
  | { kind: 'lathe'; pos: V3; profile: [number, number][]; segs?: number; mat: MatId; shadow?: boolean; capTop?: boolean }
  /** Round bar along a polyline. */
  | { kind: 'tube'; path: V3[]; r: number; segs?: number; closed?: boolean; mat: MatId; shadow?: boolean }
  /** Flat polygon (front face points, facing n) extruded back by depth. */
  | { kind: 'prism'; pts: V3[]; n: V3; depth: number; mat: MatId; shadow?: boolean }
  /** Soft grounding decal on a floor: a blob under an object, or a line along a wall (dark edge from a to b, fading over w to the left of travel). */
  | { kind: 'blob'; pos: V3; w: number; d: number; mat: MatId }
  | { kind: 'strip'; a: V3; b: V3; w: number; mat: MatId }
  /** Free quad with 0..1 UVs (light shafts, glazing). */
  | { kind: 'card'; pts: [V3, V3, V3, V3]; mat: MatId }
  /** A scanned or authored model from the art library, standing on pos. */
  | ModelPrim
  /** Many copies of one model drawn as instances (hedges, grass, balusters). */
  | ScatterPrim;

export interface ModelSpot { pos: V3; yaw: number; scale: number }
export interface ScatterPrim {
  kind: 'scatter'; mat?: undefined;
  id: string; part?: string; items: ModelSpot[];
  /** Background dressing: the reduced quality tier draws only every other item. */
  thin?: boolean;
  /** Height in metres that an item of scale 1 should have (otherwise the model's own size is used). */
  fitH?: number;
  lod?: number; shadow?: boolean;
}
export interface ModelPrim {
  kind: 'model'; mat?: undefined;
  id: string;
  pos: V3;
  /** Hangs on a wall: `pos` is on the wall plane and the model's back sits flush against it. */
  flat?: boolean;
  yaw?: number;
  /** Uniform scale, or fit: the model is scaled so its height / widest footprint side matches. */
  scale?: number;
  fitH?: number;
  fitW?: number;
  /** Non-uniform correction applied after fitting (x, y, z). */
  stretch?: V3;
  /** Only this named part of a multi-part asset. */
  part?: string;
  shadow?: boolean;
  /** Multiplies the distances at which lower detail is used (hero props > 1). */
  lodBias?: number;
  /** Fallback asset ids if the first is not in the library. */
  alt?: string[];
}

export interface RoomLight {
  /** Direction from the scene toward the sun (unit-ish). */
  sun: V3;
  sunColor: number;
  sunIntensity: number;
  fillIntensity: number;
  ambient: number;
  env: number;
  /** Colour seen through openings / skylights (linear-ish sRGB hex). */
  bg: number;
}

export interface RoomDef {
  id: string;
  chapter: number;
  name: L10n;
  prims: Prim[];
  colliders: Collider[];
  bounds: Box3;
  spawn: { pos: V3; yaw: number };
  light: RoomLight;
  /** Outdoor rooms get a sky dome. */
  outdoor?: boolean;
}

export interface EndpointDef {
  id: string;
  room: string;
  pos: V3;
  q: number;
  symbol: SymbolId;
  label: L10n;
  /** Controlled endpoints own a shutter and may be unpaired. */
  controlled?: boolean;
}

export interface ModeDef { id: string; symbol: SymbolId; label: L10n; pairs: [string, string][] }

export interface ControllerDef {
  id: string;
  room: string;
  chapter: number;
  pos: V3;
  q: number;
  name: L10n;
  modes: ModeDef[];
  initial: string;
  /** Only operable after this chapter is completed. */
  requiresChapter?: number;
  /** Once switched away from the initial mode it stays there. */
  oneWay?: boolean;
}

export interface CarryDef { id: string; chapter: number; room: string; pos: V3; symbol: SymbolId }
export interface SocketDef { id: string; chapter: number; room: string; pos: V3; accepts: string; symbol: SymbolId }
export interface GateDef { id: string; room: string; box: Box3; socket: string; axis: 'x' | 'z' }
export interface ZoneDef { id: string; room: string; box: Box3 }
export interface ChapterDef { n: number; title: L10n; spawn: { room: string; pos: V3; yaw: number } }

export interface WorldDef {
  rooms: RoomDef[];
  endpoints: EndpointDef[];
  /** Fixed two-way pairings that never change. */
  fixedPairs: [string, string][];
  controllers: ControllerDef[];
  carryables: CarryDef[];
  sockets: SocketDef[];
  gates: GateDef[];
  zones: ZoneDef[];
  chapters: ChapterDef[];
  start: { room: string; pos: V3; yaw: number };
}

export type BoxPhase = 'free' | 'held' | 'latched' | 'recovering';

export interface BoxState {
  id: string;
  room: string;
  pos: V3;
  prevPos: V3;
  vy: number;
  phase: BoxPhase;
  resting: boolean;
  /** Seconds left in the recovering phase. */
  timer: number;
  /** Quarter-turn orientation (visual only; collision is a cube). */
  q: number;
}

export interface PlayerState {
  room: string;
  pos: V3;
  prevPos: V3;
  vel: V3;
  yaw: number;
  prevYaw: number;
  pitch: number;
  grounded: boolean;
  held: string | null;
  holdT: number;
  stepAcc: number;
  /** Visual-only vertical smoothing after stepping onto ledges. */
  eyeLag: number;
}

export interface ControllerState { mode: string; phase: 'idle' | 'closing' | 'opening'; timer: number; pending: string | null }

export interface Progress {
  completed: boolean[];        // index 1..6
  homeOperated: boolean;
  cameHome: boolean;
  enteredHall: boolean;
  hintTier: Record<string, number>;
  tutorial: { moved: boolean; looked: boolean; crossed: boolean; carried: boolean };
  endingSeen: boolean;
}

export type Focus =
  | { kind: 'none' }
  | { kind: 'pickup'; id: string }
  | { kind: 'drop'; valid: boolean; knob?: string }
  | { kind: 'dock'; socket: string }
  | { kind: 'knob'; id: string; next: string; busyHands: boolean; locked: boolean };

export type GameEvent =
  | { type: 'step'; surface: Surface }
  | { type: 'portal'; from: string; to: string }
  | { type: 'pickup'; id: string }
  | { type: 'drop'; id: string }
  | { type: 'dropBlocked' }
  | { type: 'thud'; id: string }
  | { type: 'latch'; socket: string; box: string }
  | { type: 'gate'; id: string }
  | { type: 'knobStart'; id: string }
  | { type: 'knobSwitched'; id: string; mode: string }
  | { type: 'knobBlocked'; id: string; reason: 'threshold' | 'hands' | 'locked' }
  | { type: 'recover'; id: string }
  | { type: 'playerRecover' }
  | { type: 'chapterStart'; n: number }
  | { type: 'chapterDone'; n: number }
  | { type: 'ending' }
  | { type: 'saved' };

export interface TickInput {
  moveX: number;
  moveY: number;
  lookX: number;
  lookY: number;
  interact: boolean;
}

export const BOX_HALF = 0.2;
export const PLAYER_R = 0.28;
export const PLAYER_H = 1.7;
export const EYE_H = 1.58;
export const STEP_H = 0.3;
export const TICK = 1 / 60;

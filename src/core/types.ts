import type { Box3, V3 } from './math';

export type Lang = 'en' | 'zh';
export type L10n = Record<Lang, string>;
export type SymbolId = 'leaf' | 'moon' | 'ripple' | 'sun' | 'home' | 'arch' | 'star' | 'key' | 'closed' | 'cube';

export type MatId =
  | 'plaster' | 'plasterWarm' | 'plasterSage' | 'wood' | 'woodDark' | 'terrazzo' | 'stone' | 'stoneDark'
  | 'brass' | 'green' | 'foliage' | 'foliageDark' | 'grass' | 'roof' | 'white' | 'glass' | 'gravel'
  | 'skyGlow' | 'water' | 'fabric' | 'trunk';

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
  | { kind: 'inlay'; symbol: SymbolId; pos: V3; size: number; mat: MatId };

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

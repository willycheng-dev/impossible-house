import type { SymbolId } from '../core/types';

/**
 * Door/room symbols as filled outlines in a unit square (x right, y up,
 * roughly [-0.5,0.5]). The same paths feed canvas plaques, DOM icons and
 * extruded 3D emblems, so a symbol looks identical everywhere.
 */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadTo(cx: number, cy: number, x: number, y: number): void;
  arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw: boolean): void;
  close(): void;
}
export type Outline = (p: PathSink) => void;

const circle = (cx: number, cy: number, r: number, hole = false): Outline => (p) => {
  p.moveTo(cx + r, cy); p.arc(cx, cy, r, 0, Math.PI * 2, !hole); p.close();
};
const poly = (pts: [number, number][]): Outline => (p) => {
  p.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i]![0], pts[i]![1]);
  p.close();
};

/** Each symbol is a list of solid outlines plus optional holes cut from the first outline. */
export interface SymbolShape { solids: Outline[]; holes?: Outline[] }

const wave = (y: number): Outline => (p) => {
  const t = 0.05, a = 0.07;
  p.moveTo(-0.42, y - t);
  p.quadTo(-0.21, y - t + a * 2, 0, y - t); p.quadTo(0.21, y - t - a * 2, 0.42, y - t);
  p.lineTo(0.42, y + t);
  p.quadTo(0.21, y + t - a * 2, 0, y + t); p.quadTo(-0.21, y + t + a * 2, -0.42, y + t);
  p.close();
};

export const SYMBOLS: Record<SymbolId, SymbolShape> = {
  leaf: {
    solids: [(p) => {
      p.moveTo(-0.3, -0.38);
      p.quadTo(-0.42, 0.3, 0.34, 0.42);
      p.quadTo(0.42, -0.34, -0.3, -0.38);
      p.close();
    }, poly([[-0.44, -0.46], [-0.38, -0.5], [-0.24, -0.34], [-0.3, -0.3]])],
  },
  moon: {
    solids: [(p) => {
      p.moveTo(0.12, 0.42);
      p.arc(-0.02, 0, 0.44, 1.25, -1.25 + Math.PI * 2, true);
      p.quadTo(-0.22, -0.02, 0.12, 0.42);
      p.close();
    }],
  },
  ripple: { solids: [wave(0.24), wave(0), wave(-0.24)] },
  sun: {
    solids: [circle(0, 0, 0.2), ...Array.from({ length: 8 }, (_, i): Outline => {
      const a = (i * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a), w = 0.045;
      return poly([[c * 0.28 - s * w, s * 0.28 + c * w], [c * 0.46 - s * w * 0.4, s * 0.46 + c * w * 0.4], [c * 0.46 + s * w * 0.4, s * 0.46 - c * w * 0.4], [c * 0.28 + s * w, s * 0.28 - c * w]]);
    })],
  },
  home: {
    solids: [poly([[-0.46, 0.0], [0, 0.44], [0.46, 0.0], [0.34, 0.0], [0.34, -0.42], [0.09, -0.42], [0.09, -0.12], [-0.09, -0.12], [-0.09, -0.42], [-0.34, -0.42], [-0.34, 0.0]])],
  },
  arch: {
    solids: [(p) => {
      p.moveTo(-0.34, -0.44); p.lineTo(-0.34, 0.1); p.arc(0, 0.1, 0.34, Math.PI, 0, false); p.lineTo(0.34, -0.44);
      p.lineTo(0.2, -0.44); p.lineTo(0.2, 0.1); p.arc(0, 0.1, 0.2, 0, Math.PI, true); p.lineTo(-0.2, -0.44);
      p.close();
    }],
  },
  star: {
    solids: [poly(Array.from({ length: 16 }, (_, i): [number, number] => {
      const a = (i * Math.PI) / 8 + Math.PI / 2, r = i % 2 ? 0.2 : (i % 4 === 0 ? 0.46 : 0.3);
      return [Math.cos(a) * r, Math.sin(a) * r];
    }))],
  },
  key: {
    solids: [circle(0, 0.22, 0.2), poly([[-0.05, 0.06], [0.05, 0.06], [0.05, -0.46], [-0.05, -0.46]]), poly([[0.05, -0.28], [0.2, -0.28], [0.2, -0.2], [0.05, -0.2]]), poly([[0.05, -0.44], [0.16, -0.44], [0.16, -0.36], [0.05, -0.36]])],
    holes: [circle(0, 0.22, 0.09, true)],
  },
  closed: { solids: [poly([[-0.38, -0.07], [0.38, -0.07], [0.38, 0.07], [-0.38, 0.07]])] },
  cube: {
    solids: [poly([[-0.34, -0.34], [0.34, -0.34], [0.34, 0.34], [-0.34, 0.34]])],
    holes: [poly([[-0.2, -0.2], [-0.2, 0.2], [0.2, 0.2], [0.2, -0.2]])],
  },
};

/** Draw a symbol on a 2D canvas, centred at (cx,cy) with the given size in pixels. */
export function drawSymbol(ctx: CanvasRenderingContext2D, id: SymbolId, cx: number, cy: number, size: number, fill: string): void {
  const sink: PathSink = {
    moveTo: (x, y) => ctx.moveTo(cx + x * size, cy - y * size),
    lineTo: (x, y) => ctx.lineTo(cx + x * size, cy - y * size),
    quadTo: (qx, qy, x, y) => ctx.quadraticCurveTo(cx + qx * size, cy - qy * size, cx + x * size, cy - y * size),
    // `ccw` means anticlockwise in y-up maths. Canvas y points down, so angles negate; the flag keeps its meaning.
    arc: (ax, ay, r, a0, a1, ccw) => ctx.arc(cx + ax * size, cy - ay * size, r * size, -a0, -a1, ccw),
    close: () => ctx.closePath(),
  };
  const s = SYMBOLS[id];
  ctx.beginPath();
  for (const o of s.solids) o(sink);
  for (const o of s.holes ?? []) o(sink);
  ctx.fillStyle = fill;
  ctx.fill('evenodd');
}

/** Inline SVG path data for DOM icons (viewBox -0.5 -0.5 1 1, y flipped). */
export function symbolSvgPath(id: SymbolId): string {
  let d = '';
  const f = (n: number) => n.toFixed(3);
  const sink: PathSink = {
    moveTo: (x, y) => { d += `M${f(x)} ${f(-y)}`; },
    lineTo: (x, y) => { d += `L${f(x)} ${f(-y)}`; },
    quadTo: (qx, qy, x, y) => { d += `Q${f(qx)} ${f(-qy)} ${f(x)} ${f(-y)}`; },
    arc: (cx, cy, r, a0, a1, ccw) => {
      let sweep = ccw ? a1 - a0 : a0 - a1;
      while (sweep < 0) sweep += Math.PI * 2;
      if (sweep > Math.PI * 2 - 1e-6) {
        // Full circle: two half arcs.
        d += `A${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(-cy)}A${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(-cy)}`;
        return;
      }
      const ex = cx + r * Math.cos(a1), ey = cy + r * Math.sin(a1);
      // SVG y points down: anticlockwise in y-up maths is sweep-flag 0.
      d += `L${f(cx + r * Math.cos(a0))} ${f(-(cy + r * Math.sin(a0)))}A${f(r)} ${f(r)} 0 ${sweep > Math.PI ? 1 : 0} ${ccw ? 0 : 1} ${f(ex)} ${f(-ey)}`;
    },
    close: () => { d += 'Z'; },
  };
  const s = SYMBOLS[id];
  for (const o of s.solids) o(sink);
  for (const o of s.holes ?? []) o(sink);
  return d;
}

export function symbolSvg(id: SymbolId, cls = 'sym'): string {
  return `<svg class="${cls}" viewBox="-0.5 -0.5 1 1" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${symbolSvgPath(id)}"/></svg>`;
}

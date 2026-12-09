import { describe, expect, it } from 'vitest';
import {
  DOOR_H, DOOR_W, type Frame, type V3, crossesOpening, rotQ, signedDist, toLocal, toWorld, v3, xfBetween, xfDir, xfInverse, xfPoint, xfYaw,
} from '../src/core/math';
import { viewDir } from '../src/core/player';

// Expected values below are worked out by hand from the definition
//   T(A→B) = B · Ry(180°) · A⁻¹
// (not by calling the code under test), so a sign error cannot hide.
const near = (a: V3, b: V3, eps = 1e-9) => { expect(a.x).toBeCloseTo(b.x, 9); expect(a.y).toBeCloseTo(b.y, 9); expect(a.z).toBeCloseTo(b.z, 9); void eps; };
const cross = (a: V3, b: V3): V3 => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);

describe('quarter-turn rotation', () => {
  it('rotates +Z to +X, -Z, -X for q = 1, 2, 3 (door normals)', () => {
    near(rotQ(v3(0, 0, 1), 0), v3(0, 0, 1));
    near(rotQ(v3(0, 0, 1), 1), v3(1, 0, 0));
    near(rotQ(v3(0, 0, 1), 2), v3(0, 0, -1));
    near(rotQ(v3(0, 0, 1), 3), v3(-1, 0, 0));
  });
  it('never changes height and keeps the world right-handed', () => {
    const a = v3(0.3, 1.1, -2), b = v3(-1.5, 0.2, 0.7);
    for (let q = 0; q < 4; q++) {
      expect(rotQ(a, q).y).toBe(a.y);
      near(rotQ(cross(a, b), q), cross(rotQ(a, q), rotQ(b, q)));     // no mirroring
      expect(Math.hypot(rotQ(a, q).x, rotQ(a, q).z)).toBeCloseTo(Math.hypot(a.x, a.z), 12);
    }
  });
});

describe('portal transform T(A→B)', () => {
  it('180° pair (doors face each other): pure translation', () => {
    const A: Frame = { pos: v3(0, 0, 0), q: 0 };      // normal +Z
    const B: Frame = { pos: v3(10, 0, 5), q: 2 };     // normal -Z
    const T = xfBetween(A, B);
    // 1 m in front of A, 0.3 m to its right, 1.58 m up → 1 m behind B's plane, same side offset, same height.
    near(xfPoint(T, v3(0.3, 1.58, 1)), v3(10.3, 1.58, 6));
    expect(signedDist(B, xfPoint(T, v3(0.3, 1.58, 1)))).toBeCloseTo(-1, 12);
    // A point on A's plane lands on B's plane.
    near(xfPoint(T, v3(-0.6, 0, 0)), v3(9.4, 0, 5));
    // Directions are not translated and not rotated here.
    near(xfDir(T, v3(0, 0, -1)), v3(0, 0, -1));
  });

  it('90° pair: positions, headings and velocities turn together', () => {
    const A: Frame = { pos: v3(2, 0, 3), q: 0 };      // normal +Z
    const B: Frame = { pos: v3(-4, 1, 7), q: 1 };     // normal +X, one metre higher
    const T = xfBetween(A, B);
    // A-local (0.3, 0.5, 1.0) → Ry(180°) → (-0.3, 0.5, -1.0) → B-world: x = -4 - 1.0, y = 1 + 0.5, z = 7 + 0.3
    near(xfPoint(T, v3(2.3, 0.5, 4)), v3(-5, 1.5, 7.3));
    // Walking into A (toward -Z) means walking out of B along its normal (+X).
    near(xfDir(T, v3(0, 0, -1)), v3(1, 0, 0));
    // Strafing right while entering (+X) becomes strafing toward +Z... seen from above the turn is one consistent rotation.
    near(xfDir(T, v3(1, 0, 0)), v3(0, 0, 1));
    // Up stays up.
    near(xfDir(T, v3(0, 1, 0)), v3(0, 1, 0));
    // Heading: looking into A (yaw 0 → forward -Z) must look along +X afterwards.
    near(viewDir(xfYaw(T, 0), 0), v3(1, 0, 0));
    // The same turn applies to an oblique heading with pitch.
    const d = viewDir(0.4, -0.3);
    near(viewDir(xfYaw(T, 0.4), -0.3), xfDir(T, d));
    // Speed is preserved.
    const v = v3(1.7, 0, -2.4);
    expect(Math.hypot(xfDir(T, v).x, xfDir(T, v).z)).toBeCloseTo(Math.hypot(v.x, v.z), 12);
  });

  it('all sixteen orientation combinations map front-of-A onto back-of-B without mirroring', () => {
    for (let qa = 0; qa < 4; qa++) for (let qb = 0; qb < 4; qb++) {
      const A: Frame = { pos: v3(1.5, 0.5, -2), q: qa }, B: Frame = { pos: v3(-7, 2, 4.25), q: qb };
      const T = xfBetween(A, B);
      const local = v3(0.41, 1.2, 0.83);                        // right, up, in front (door-local)
      const p = xfPoint(T, toWorld(A, local));
      const lb = toLocal(B, p);
      // Seen from B's side the point is behind the plane, at the same height, mirrored left/right
      // exactly as when two people face each other through a doorway.
      near(lb, v3(-0.41, 1.2, -0.83));
      near(xfDir(T, cross(v3(1, 0, 0), v3(0, 0, 1))), cross(xfDir(T, v3(1, 0, 0)), xfDir(T, v3(0, 0, 1))));
    }
  });

  it('round trip A→B→A is the identity; the inverse is the reverse pairing', () => {
    const A: Frame = { pos: v3(2, 0, 3), q: 3 }, B: Frame = { pos: v3(-4, 1, 7), q: 1 };
    const T = xfBetween(A, B), R = xfBetween(B, A), I = xfInverse(T);
    expect(I.q).toBe(R.q); near(I.t, R.t);
    for (const p of [v3(0, 0, 0), v3(3.3, 1.58, -8.25), v3(-12, 0.2, 5.5)]) {
      near(xfPoint(R, xfPoint(T, p)), p);
      near(xfDir(R, xfDir(T, p)), p);
    }
    expect(Math.cos(xfYaw(R, xfYaw(T, 0.7)))).toBeCloseTo(Math.cos(0.7), 12);
    expect(Math.sin(xfYaw(R, xfYaw(T, 0.7)))).toBeCloseTo(Math.sin(0.7), 12);
  });
});

describe('crossing detection', () => {
  const F: Frame = { pos: v3(5, 0, -3), q: 1 };          // opening in the plane x = 5, room on the +X side
  it('frontal crossing through the middle', () => {
    expect(crossesOpening(F, v3(5.2, 0, -3), v3(4.9, 0, -3))).toBeCloseTo(2 / 3, 9);
  });
  it('oblique crossing counts where the path meets the plane', () => {
    // from (5.3, z=-3.5) to (4.7, z=-2.9): meets x=5 at z=-3.2 → 0.2 m off-centre, inside the 0.6 m half-width
    expect(crossesOpening(F, v3(5.3, 0, -3.5), v3(4.7, 0, -2.9))).toBeCloseTo(0.5, 9);
  });
  it('direction of travel matters, the way the player faces does not', () => {
    expect(crossesOpening(F, v3(4.9, 0, -3), v3(5.2, 0, -3))).toBe(-1);      // back to front is the partner door's job
    expect(crossesOpening(F, v3(5.2, 0, -3), v3(5.05, 0, -3))).toBe(-1);     // did not reach the plane
  });
  it('starting exactly on the plane and stepping back still crosses exactly once', () => {
    expect(crossesOpening(F, v3(5, 0, -3), v3(4.95, 0, -3))).toBe(0);
    expect(crossesOpening(F, v3(4.95, 0, -3), v3(4.9, 0, -3))).toBe(-1);
  });
  it('misses outside the jambs, above the head and with margins applied', () => {
    expect(crossesOpening(F, v3(5.1, 0, -3 + DOOR_W / 2 + 0.01), v3(4.9, 0, -3 + DOOR_W / 2 + 0.01))).toBe(-1);
    expect(crossesOpening(F, v3(5.1, DOOR_H + 0.01, -3), v3(4.9, DOOR_H + 0.01, -3))).toBe(-1);
    expect(crossesOpening(F, v3(5.1, 0, -2.5), v3(4.9, 0, -2.5))).toBeGreaterThanOrEqual(0);
    expect(crossesOpening(F, v3(5.1, 0, -2.5), v3(4.9, 0, -2.5), 0.2)).toBe(-1);
  });
  it('sliding along the wall never counts', () => {
    expect(crossesOpening(F, v3(5.3, 0, -4), v3(5.3, 0, -2))).toBe(-1);
  });
});

#!/usr/bin/env python3
"""Stage 1 of the model build (Blender / bpy): import a Poly Haven glTF, bake transforms, re-origin,
generate LOD0/LOD1/LOD2 and export an intermediate GLB (assets-src/.build/<id>/stage.glb + stage.json).

Usage: python3 -I tools/art/build_models.py <id>

LOD strategy
  * "structural" geometry (furniture, pots, trunks, big connected pieces): Blender collapse decimation
    (UVs are interpolated by the modifier), sharp edges derived from the source normals, weighted normals after.
  * "clutter" (many small loose islands: leaf cards / modelled leaves, twigs, pebbles, petals): each island is
    first collapsed down to a per-LOD floor, the rest of the reduction comes from deleting a deterministic,
    spatially stratified pseudo-random subset of islands and scaling the survivors up about their centres
    (area compensation) so that canopies keep their volume.  Kept sets are nested (LOD2 ⊂ LOD1 ⊂ LOD0).
"""
import json
import math
import os
import sys
import time
import zlib

import bpy
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CFG = json.load(open(os.path.join(HERE, "assets.json")))

PLANT_CATS = ("tree", "shrub", "potted")
# minimum average triangles a clutter island keeps before islands start being deleted (LOD0, LOD1, LOD2)
ISLAND_FLOOR = {"tree": (8, 6, 4), "shrub": (8, 6, 4), "potted": (10, 6, 4)}
SCALE_CAP_ALPHA = (3.0, 4.0, 6.0)  # max up-scaling of surviving alpha-tested leaf islands per LOD
# trees: geometric error cap of the wood (trunk / branches / twigs) per LOD, as a fraction of the part's bbox diagonal
WOOD_ERR = (0.001, 0.0025, 0.005)
WOOD_ERR_THICKNESS = 0.3   # ... and never more than this fraction of a branch's own thickness (tubes stay tubes:
                           # a round tube reaches a triangular cross-section at 0.25, a flat strip only at 0.5)
WOOD_ERR_FLOOR = 0.35      # twigs thinner than the LOD's error cap may still use this fraction of it
WOOD_SHARE = (0.5, 0.8)    # soft / hard share of the LOD's maximum triangle budget that wood may take


def log(*a):
    print("[build]", *a, flush=True)


# --------------------------------------------------------------------------------------- triangle soups
class Soup:
    """Indexed triangle mesh with per-corner UVs / normals and per-face material index."""

    __slots__ = ("P", "F", "UV", "N", "M")

    def __init__(self, P, F, UV, N, M):
        self.P, self.F, self.UV, self.N, self.M = P, F, UV, N, M

    @property
    def ntris(self):
        return len(self.F)

    def subset(self, mask):
        F = self.F[mask]
        used = np.zeros(len(self.P), dtype=bool)
        used[F.ravel()] = True
        remap = np.cumsum(used) - 1
        return Soup(self.P[used].copy(), remap[F].astype(np.int32), self.UV[mask], self.N[mask], self.M[mask])

    def area(self):
        a, b, c = self.P[self.F[:, 0]], self.P[self.F[:, 1]], self.P[self.F[:, 2]]
        return 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1)


def concat(soups):
    soups = [s for s in soups if s is not None and s.ntris]
    if not soups:
        return Soup(np.zeros((0, 3), np.float32), np.zeros((0, 3), np.int32), np.zeros((0, 3, 2), np.float32),
                    np.zeros((0, 3, 3), np.float32), np.zeros((0,), np.int32))
    off = np.cumsum([0] + [len(s.P) for s in soups[:-1]])
    return Soup(np.concatenate([s.P for s in soups]), np.concatenate([s.F + o for s, o in zip(soups, off)]).astype(np.int32),
                np.concatenate([s.UV for s in soups]), np.concatenate([s.N for s in soups]), np.concatenate([s.M for s in soups]))


def mesh_to_soup(me, mat_index_map=None, matrix=None):
    nv, nl, nf = len(me.vertices), len(me.loops), len(me.polygons)
    P = np.empty(nv * 3, np.float32); me.vertices.foreach_get("co", P); P = P.reshape(-1, 3).astype(np.float64)
    lt = np.empty(nf, np.int32); me.polygons.foreach_get("loop_total", lt)
    if nf and not (lt == 3).all():
        raise RuntimeError("mesh is not triangulated")
    ls = np.empty(nf, np.int32); me.polygons.foreach_get("loop_start", ls)
    lv = np.empty(nl, np.int32); me.loops.foreach_get("vertex_index", lv)
    idx = ls[:, None] + np.arange(3)[None, :]
    F = lv[idx]
    if me.uv_layers:
        uvl = me.uv_layers.active or me.uv_layers[0]
        # prefer the layer used for rendering
        for l in me.uv_layers:
            if l.active_render:
                uvl = l
        uv = np.empty(nl * 2, np.float32); uvl.data.foreach_get("uv", uv); UV = uv.reshape(-1, 2)[idx]
    else:
        UV = np.zeros((nf, 3, 2), np.float32)
    cn = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get("vector", cn); N = cn.reshape(-1, 3)[idx]
    mi = np.empty(nf, np.int32); me.polygons.foreach_get("material_index", mi)
    M = mi if mat_index_map is None else np.asarray(mat_index_map, np.int32)[np.clip(mi, 0, len(mat_index_map) - 1)]
    # weld co-located vertices (the importer keeps verts with different normals split, which would let the
    # decimator tear hard edges open); UVs / normals live on corners so nothing is lost.
    if nv:
        key = np.ascontiguousarray(P.astype(np.float32) + np.float32(0.0)).view(np.dtype((np.void, 12))).ravel()
        _, first, inv = np.unique(key, return_index=True, return_inverse=True)
        if len(first) < nv:
            P = P[first]
            F = inv.ravel()[F]
    if matrix is not None:
        A = np.array(matrix, dtype=np.float64)
        P = P @ A[:3, :3].T + A[:3, 3]
        NM = np.linalg.inv(A[:3, :3]).T
        N = N.astype(np.float64) @ NM.T
        N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-20)
        if np.linalg.det(A[:3, :3]) < 0:  # mirrored: flip winding
            F, UV, N = F[:, ::-1], UV[:, ::-1], N[:, ::-1]
    s = Soup(P, np.ascontiguousarray(F, dtype=np.int32), np.ascontiguousarray(UV, np.float32), np.ascontiguousarray(N, np.float32), M.astype(np.int32))
    deg = (s.F[:, 0] == s.F[:, 1]) | (s.F[:, 1] == s.F[:, 2]) | (s.F[:, 0] == s.F[:, 2])
    return s.subset(~deg) if deg.any() else s


def sharp_edge_keys(s):
    """Undirected edges (as lo*nv+hi keys) across which the source corner normals are discontinuous."""
    nv = len(s.P)
    a = s.F.ravel()
    b = s.F[:, [1, 2, 0]].ravel()
    na = s.N.reshape(-1, 3)
    nb = s.N[:, [1, 2, 0]].reshape(-1, 3)
    swap = a > b
    lo, hi = np.where(swap, b, a).astype(np.int64), np.where(swap, a, b).astype(np.int64)
    nlo, nhi = np.where(swap[:, None], nb, na), np.where(swap[:, None], na, nb)
    key = lo * nv + hi
    order = np.argsort(key, kind="stable")
    key, nlo, nhi = key[order], nlo[order], nhi[order]
    uk, start, count = np.unique(key, return_index=True, return_counts=True)
    sharp = count > 2
    two = count == 2
    i0 = start[two]
    d = np.minimum((nlo[i0] * nlo[i0 + 1]).sum(1), (nhi[i0] * nhi[i0 + 1]).sum(1))
    sharp[two] = d < 0.9995
    return uk[sharp]


def soup_to_mesh(s, name, custom_normals=True, sharp=False):
    me = bpy.data.meshes.new(name)
    nt = s.ntris
    me.vertices.add(len(s.P)); me.vertices.foreach_set("co", s.P.astype(np.float32).ravel())
    me.loops.add(nt * 3); me.loops.foreach_set("vertex_index", s.F.ravel())
    me.polygons.add(nt); me.polygons.foreach_set("loop_start", np.arange(0, nt * 3, 3, dtype=np.int32))
    try:
        me.polygons.foreach_set("loop_total", np.full(nt, 3, dtype=np.int32))
    except Exception:  # read-only in recent versions (derived from loop_start)
        pass
    me.polygons.foreach_set("material_index", s.M)
    me.polygons.foreach_set("use_smooth", np.ones(nt, dtype=bool))
    uv = me.uv_layers.new(name="UVMap")
    uv.data.foreach_set("uv", s.UV.ravel())
    me.update(calc_edges=True)
    if sharp:
        keys = sharp_edge_keys(s)
        ev = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get("vertices", ev); ev = ev.reshape(-1, 2).astype(np.int64)
        ek = np.minimum(ev[:, 0], ev[:, 1]) * len(s.P) + np.maximum(ev[:, 0], ev[:, 1])
        flags = np.isin(ek, keys)
        attr = me.attributes.get("sharp_edge") or me.attributes.new("sharp_edge", "BOOLEAN", "EDGE")
        attr.data.foreach_set("value", flags)
    if custom_normals and nt:
        me.normals_split_custom_set(s.N.reshape(-1, 3).tolist())
    return me


_tmp_coll = None


def decimate(s, ratio, weighted_normals=True):
    """Blender collapse decimation of a soup (UVs preserved, sharp edges kept, weighted normals recomputed)."""
    global _tmp_coll
    if ratio >= 0.985 or s.ntris < 8:
        return s
    if _tmp_coll is None:
        _tmp_coll = bpy.data.collections.new("tmp")
        bpy.context.scene.collection.children.link(_tmp_coll)
    me = soup_to_mesh(s, "tmp_decimate", custom_normals=False, sharp=True)
    ob = bpy.data.objects.new("tmp_decimate", me)
    _tmp_coll.objects.link(ob)
    md = ob.modifiers.new("dec", "DECIMATE")
    md.decimate_type = "COLLAPSE"
    md.ratio = float(max(ratio, 1e-4))
    md.use_collapse_triangulate = True
    if weighted_normals:
        wn = ob.modifiers.new("wn", "WEIGHTED_NORMAL")
        wn.mode = "FACE_AREA"
        wn.weight = 50
        wn.keep_sharp = True
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    ev = ob.evaluated_get(dg)
    em = ev.to_mesh()
    out = mesh_to_soup(em)
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return out


def decimate_to(s, target):
    """Decimate to at most `target` triangles (a couple of corrective passes if Blender overshoots)."""
    if s.ntris <= target:
        return s
    ratio = target / s.ntris
    out = decimate(s, ratio)
    for _ in range(3):
        if out.ntris <= target:
            break
        ratio *= 0.97 * target / out.ntris
        out = decimate(s, ratio)
    return out


# --------------------------------------------------------------------------------------------- islands
def face_islands(s):
    nv = len(s.P)
    e = np.concatenate([s.F[:, [0, 1]], s.F[:, [1, 2]]])
    g = coo_matrix((np.ones(len(e), np.int8), (e[:, 0], e[:, 1])), shape=(nv, nv))
    n, lab = connected_components(g, directed=False)
    return n, lab, lab[s.F[:, 0]]


def radical_inverse(i):
    i = np.asarray(i, dtype=np.uint64)
    out = np.zeros(len(i), dtype=np.float64)
    f = 0.5
    while i.any():
        out += f * (i & np.uint64(1))
        i = i >> np.uint64(1)
        f *= 0.5
    return out


def morton_order(c):
    lo, hi = c.min(0), c.max(0)
    q = ((c - lo) / np.maximum(hi - lo, 1e-9) * 1023).astype(np.uint64)
    code = np.zeros(len(c), dtype=np.uint64)
    for bit in range(10):
        for ax in range(3):
            code |= ((q[:, ax] >> np.uint64(bit)) & np.uint64(1)) << np.uint64(3 * bit + ax)
    return np.argsort(code, kind="stable")


def trim_islands(s, target, keep_min=1):
    """Hard guard: drop the smallest loose islands (by extent) until the soup has at most `target` triangles."""
    if s.ntris <= target:
        return s
    n, vlab, flab = face_islands(s)
    if n <= keep_min:
        return s
    mn = np.full((n, 3), np.inf); mx = np.full((n, 3), -np.inf)
    np.minimum.at(mn, vlab, s.P); np.maximum.at(mx, vlab, s.P)
    order = np.argsort(-np.linalg.norm(mx - mn, axis=1), kind="stable")
    cum = np.cumsum(np.bincount(flab, minlength=n)[order])
    nkeep = max(keep_min, int(np.searchsorted(cum, target, side="right")))
    kept = np.zeros(n, dtype=bool); kept[order[:nkeep]] = True
    return s.subset(kept[flab])


class Clutter:
    """A group of small loose islands sharing one material."""

    def __init__(self, soup, alpha, by_size, seed, part_diag, alpha_img=None):
        self.soup, self.alpha = soup, alpha
        n, vlab, flab = face_islands(soup)
        self.n, self.vlab, self.flab = n, vlab, flab
        mn = np.full((n, 3), np.inf); mx = np.full((n, 3), -np.inf)
        np.minimum.at(mn, vlab, soup.P); np.maximum.at(mx, vlab, soup.P)
        self.diag = np.linalg.norm(mx - mn, axis=1)
        self.max_extent = 0.3 * part_diag
        self.itris = np.bincount(flab, minlength=n)
        cnt = np.bincount(vlab, minlength=n).astype(np.float64)
        self.centroid = np.stack([np.bincount(vlab, weights=soup.P[:, k], minlength=n) / cnt for k in range(3)], axis=1)
        if by_size:  # twigs: keep the biggest first
            self.rank_order = np.argsort(-self.diag, kind="stable")
        else:  # spatially stratified, deterministic pseudo-random: van-der-Corput over a (shuffled-offset) Morton walk
            order = morton_order(self.centroid)
            u = radical_inverse(np.arange(n)) + (seed % 9973) / 9973.0
            u -= np.floor(u)
            self.rank_order = order[np.argsort(u, kind="stable")]
        self._curve = None
        self._card = None
        self.used_cards = False
        self.alpha_img = alpha_img
        self.median = float(np.median(self.itris)) if n else 0.0
        self.tris = soup.ntris
        self.area_total = float(soup.area().sum())

    def card_fit(self):
        """Least-squares affine map UV -> 3D per island.  When the alpha texture (not the geometry) defines the
        leaf outline, an island can be replaced by one textured quad spanning its UV bounding box."""
        if self._card is not None:
            return self._card
        s, n = self.soup, self.n
        card = {"ok": False}
        self._card = card
        if not self.alpha or self.alpha_img is None or n < 12:
            return card
        lab = np.repeat(self.flab, 3)
        uv = s.UV.reshape(-1, 2).astype(np.float64)
        P = s.P[s.F.ravel()]

        def bsum(w):
            return np.bincount(lab, weights=w, minlength=n)

        cnt = bsum(np.ones(len(lab)))
        um, vm = bsum(uv[:, 0]) / cnt, bsum(uv[:, 1]) / cnt
        u, v = uv[:, 0] - um[lab], uv[:, 1] - vm[lab]
        Pm = np.stack([bsum(P[:, k]) / cnt for k in range(3)], 1)
        Q = P - Pm[lab]
        suu, suv, svv = bsum(u * u), bsum(u * v), bsum(v * v)
        det = suu * svv - suv ** 2
        good = det > 1e-12 * np.maximum(suu * svv, 1e-30)
        dets = np.where(good, det, 1.0)
        A = np.zeros((n, 2, 3))
        for k in range(3):
            bu, bv = bsum(u * Q[:, k]), bsum(v * Q[:, k])
            A[:, 0, k] = np.where(good, (svv * bu - suv * bv) / dets, 0)
            A[:, 1, k] = np.where(good, (suu * bv - suv * bu) / dets, 0)
        fit = u[:, None] * A[lab, 0] + v[:, None] * A[lab, 1]
        res = np.sqrt(bsum(((Q - fit) ** 2).sum(1)) / cnt) / np.maximum(self.diag, 1e-9)
        b = np.empty((n, 4))
        b[:, 0] = np.inf; b[:, 1] = -np.inf; b[:, 2] = np.inf; b[:, 3] = -np.inf
        np.minimum.at(b[:, 0], lab, uv[:, 0]); np.maximum.at(b[:, 1], lab, uv[:, 0])
        np.minimum.at(b[:, 2], lab, uv[:, 1]); np.maximum.at(b[:, 3], lab, uv[:, 1])
        t = s.UV.astype(np.float64)
        ta = 0.5 * np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1]))
        geom_cov = np.bincount(self.flab, weights=ta, minlength=n) / np.maximum((b[:, 1] - b[:, 0]) * (b[:, 3] - b[:, 2]), 1e-12)
        # alpha coverage inside each UV bbox (summed-area table; Blender UVs have v pointing up)
        al = self.alpha_img
        H, W = al.shape
        I = np.pad(np.cumsum(np.cumsum(al, axis=0, dtype=np.float64), axis=1), ((1, 0), (1, 0)))
        x0 = np.clip(b[:, 0] * W, 0, W - 1).astype(int); x1 = np.maximum(np.clip(b[:, 1] * W, 1, W).astype(int), x0 + 1)
        y0 = np.clip((1 - b[:, 3]) * H, 0, H - 1).astype(int); y1 = np.maximum(np.clip((1 - b[:, 2]) * H, 1, H).astype(int), y0 + 1)
        alpha_cov = (I[y1, x1] - I[y0, x1] - I[y1, x0] + I[y0, x0]) / ((x1 - x0) * (y1 - y0))
        inside = (b[:, 0] >= -0.01) & (b[:, 1] <= 1.01) & (b[:, 2] >= -0.01) & (b[:, 3] <= 1.01)
        usable = good & (res < 0.1) & inside & (alpha_cov <= geom_cov * 1.15 + 0.02)
        ratio = alpha_cov / np.maximum(geom_cov, 1e-6)
        # mean original normal per island (to keep the facing of the proxy consistent)
        fn = s.N.reshape(-1, 3).astype(np.float64)
        nm = np.stack([bsum(fn[:, k]) for k in range(3)], 1)
        card.update(ok=bool(usable.mean() > 0.9 and np.median(ratio) <= 1.0 and self.median > 4), usable=usable, A=A, um=um, vm=vm,
                    Pm=Pm, bbox=b, nm=nm, usable_frac=float(usable.mean()), ratio=float(np.median(ratio)))
        log(f"card fit: islands={n} usable={usable.mean():.2f} alpha/geom coverage={np.median(ratio):.2f} -> {'cards' if card['ok'] else 'no cards'}")
        return card

    def cardify(self, order, scale):
        """Quads (2 tris) for the islands listed in `order`, scaled about the island centre."""
        c = self._card
        k = len(order)
        b = c["bbox"][order]
        cu = np.stack([b[:, 0], b[:, 1], b[:, 1], b[:, 0]], 1)  # (k,4)
        cv = np.stack([b[:, 2], b[:, 2], b[:, 3], b[:, 3]], 1)
        du = cu - c["um"][order][:, None]
        dv = cv - c["vm"][order][:, None]
        si = np.clip(np.minimum(scale, self.max_extent / np.maximum(self.diag[order], 1e-9)), 1.0, None)
        A = c["A"][order]
        P = c["Pm"][order][:, None, :] + (du[:, :, None] * A[:, None, 0, :] + dv[:, :, None] * A[:, None, 1, :]) * si[:, None, None]
        nrm = np.cross(A[:, 0], A[:, 1])
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-20)
        flip = (nrm * c["nm"][order]).sum(1) < 0
        base = (np.arange(k) * 4)[:, None, None]
        tri = np.array([[0, 1, 2], [0, 2, 3]])[None]
        tri_f = np.array([[0, 2, 1], [0, 3, 2]])[None]
        F = np.where(flip[:, None, None], base + tri_f, base + tri).reshape(-1, 3)
        nrm = np.where(flip[:, None], -nrm, nrm)
        uvq = np.stack([cu, cv], -1).reshape(-1, 2)  # (k*4,2)
        UV = uvq[F].astype(np.float32)
        N = np.repeat(nrm, 2, axis=0)[:, None, :].repeat(3, axis=1).astype(np.float32)
        M = np.full(len(F), int(self.soup.M[0]), np.int32)
        return Soup(P.reshape(-1, 3), F.astype(np.int32), UV, N, M)

    def curve(self):
        """Measured behaviour of collapse decimation on a sample of this group's islands:
        [(requested ratio, achieved triangle ratio, surface-area retention)]."""
        if self._curve is None:
            pts = [(1.0, 1.0, 1.0)]
            if self.median > 4:
                cum = np.cumsum(self.itris[self.rank_order])
                n = int(np.searchsorted(cum, 6000, side="right")) + 1
                n = min(self.n, max(n, 30))
                pick = np.zeros(self.n, dtype=bool); pick[self.rank_order[:n]] = True
                smp = self.soup.subset(pick[self.flab])
                a0 = max(float(smp.area().sum()), 1e-12)
                for r in (0.7, 0.5, 0.35, 0.25, 0.18, 0.12, 0.08, 0.05, 0.03):
                    if r * self.median < 2.0:
                        break
                    d = decimate(smp, r, weighted_normals=False)
                    pts.append((r, d.ntris / smp.ntris, float(d.area().sum()) / a0))
            self._curve = pts
        return self._curve

    def floor(self, lod, floor_tris):
        """Lowest collapse ratio that keeps the islands' surface (≈ silhouette) intact at this LOD."""
        lo, hi = ((0.95, 1.05), (0.92, 1.08), (0.88, 1.12))[lod]
        kmin = min(1.0, floor_tris / max(self.median, 1.0))
        best = (1.0, 1.0)
        for r, ach, ar in self.curve()[1:]:
            if not (lo <= ar <= hi) or r < kmin * 0.999:
                break
            best = (r, ach)
        return best

    def reduce(self, target, lod, floor_tris, scale_cap):
        s = self.soup
        self.used_cards = False
        if target >= self.tris:
            return s, 1.0, 1.0
        r = target / self.tris
        req, ach = self.floor(lod, floor_tris)
        if r >= ach:  # collapse alone gets there
            out = decimate_to(s, max(int(target), 4)) if req < 0.985 or r < 0.985 else s
            if out.ntris <= target * 1.02 or self.n < 4:
                return out, 1.0, 1.0
            ach = out.ntris / self.tris  # the decimator could not reach the ratio: fall through to island removal
            req = r
        cum = np.cumsum(self.itris[self.rank_order])
        want = r / ach * self.tris
        # alternative for alpha-outlined leaves: one quad per island keeps far more of them than collapsing does
        card = self.card_fit()
        if card["ok"]:
            n_collapse = int(np.searchsorted(cum, want, side="right"))
            order = self.rank_order[card["usable"][self.rank_order]]
            n_card = min(len(order), int(target // 2))
            if n_card > 1.3 * n_collapse:
                keep_frac = n_card / self.n
                scale = min(scale_cap, math.sqrt(1.0 / keep_frac))
                self.used_cards = True
                return self.cardify(order[:n_card], scale), keep_frac, scale
        out, keep_frac, scale = s, 1.0, 1.0
        for _ in range(4):
            nkeep = int(np.searchsorted(cum, want, side="right"))
            nkeep = min(self.n, max(nkeep, 1))
            kept = np.zeros(self.n, dtype=bool)
            kept[self.rank_order[:nkeep]] = True
            keep_frac = nkeep / self.n
            scale = min(scale_cap, math.sqrt(1.0 / keep_frac))
            P = s.P
            if scale > 1.001:
                # per-island factor, limited so that no island grows beyond ~30 % of the whole part
                si = np.clip(np.minimum(scale, self.max_extent / np.maximum(self.diag, 1e-9)), 1.0, None)
                c = self.centroid[self.vlab]
                P = c + (P - c) * si[self.vlab][:, None]
            out = Soup(P, s.F, s.UV, s.N, s.M).subset(kept[self.flab])
            if req < 0.985:
                out = decimate(out, req)
            if out.ntris <= target or nkeep <= 1:
                break
            want *= 0.97 * target / out.ntris
        if out.ntris > target:
            out = trim_islands(out, target, keep_min=0 if target < 2 else 1)
        return out, keep_frac, scale


# ------------------------------------------------------------------------------------------- tree wood
def island_shape(soup):
    """Per loose island: (n, vlab, flab, area, thickness, bbox diagonal).  Thickness = 4·V/A, which is the diameter
    of a tube and ~0 for anything flat."""
    n, vlab, flab = face_islands(soup)
    P = soup.P
    cnt = np.maximum(np.bincount(vlab, minlength=n), 1).astype(np.float64)
    cen = np.stack([np.bincount(vlab, weights=P[:, k], minlength=n) / cnt for k in range(3)], axis=1)
    a = P[soup.F[:, 0]] - cen[flab]; b = P[soup.F[:, 1]] - cen[flab]; c = P[soup.F[:, 2]] - cen[flab]
    cr = np.cross(b, c)
    vol = np.abs(np.bincount(flab, weights=(a * cr).sum(1), minlength=n)) / 6.0
    area = np.bincount(flab, weights=soup.area(), minlength=n)
    mn = np.full((n, 3), np.inf); mx = np.full((n, 3), -np.inf)
    np.minimum.at(mn, vlab, P); np.maximum.at(mx, vlab, P)
    return n, vlab, flab, area, 4.0 * vol / np.maximum(area, 1e-20), np.linalg.norm(mx - mn, axis=1)


class Wood:
    """Trunk, branches and twigs of a tree.  Simplified with meshoptimizer under a hard geometric error cap
    (tools/art/simplify_wood.mjs); if that is still too heavy for the LOD the thinnest twigs are removed whole."""

    def __init__(self, soup, part_diag, tmp_dir):
        self.soup, self.pdiag, self.tmp = soup, part_diag, tmp_dir
        self.tris = soup.ntris
        self.n, self.vlab, self.flab, self.area, self.thick, self.diag = island_shape(soup)
        # render vertices: split on UV / normal seams (the simplifier recognises seams by position)
        nt = soup.ntris
        key = np.zeros(nt * 3, dtype=[("v", np.int32), ("uv", np.float32, 2), ("n", np.int16, 3)])
        key["v"] = soup.F.ravel()
        key["uv"] = soup.UV.reshape(-1, 2)
        key["n"] = np.round(soup.N.reshape(-1, 3) * 2047).astype(np.int16)
        _, first, inv = np.unique(key, return_index=True, return_inverse=True)
        self.wv = key["v"][first]                              # wedge vertex -> soup vertex
        self.wuv = soup.UV.reshape(-1, 2)[first]
        self.wn = soup.N.reshape(-1, 3)[first]
        self.widx = inv.reshape(-1, 3).astype(np.uint32)
        self.rank = np.argsort(-self.thick, kind="stable")     # thickest first
        self.M = int(np.bincount(soup.M).argmax())
        self.fm = soup.M
        self._cache = {}

    def _run(self, err):
        """Simplify every island with error cap min(err, WOOD_ERR_THICKNESS·thickness).  Returns wedge indices."""
        e_isl = np.clip(WOOD_ERR_THICKNESS * self.thick, WOOD_ERR_FLOOR * err, err)
        nb = 8
        edges = np.geomspace(WOOD_ERR_FLOOR * err, err, nb + 1)
        b_isl = np.clip(np.searchsorted(edges, e_isl, side="right") - 1, 0, nb - 1)
        os.makedirs(self.tmp, exist_ok=True)
        with open(os.path.join(self.tmp, "meta.json"), "w") as f:
            json.dump({"nverts": len(self.wv), "ntris": len(self.widx), "bins": [float(x) for x in edges[:-1]]}, f)
        self.soup.P[self.wv].astype(np.float32).tofile(os.path.join(self.tmp, "pos.f32"))
        self.widx.tofile(os.path.join(self.tmp, "idx.u32"))
        b_isl[self.flab].astype(np.uint8).tofile(os.path.join(self.tmp, "bin.u8"))
        import subprocess
        subprocess.run(["node", os.path.join(HERE, "simplify_wood.mjs"), self.tmp], check=True, cwd=ROOT)
        out = np.fromfile(os.path.join(self.tmp, "out.u32"), dtype=np.uint32).reshape(-1, 3)
        for fn in ("pos.f32", "idx.u32", "bin.u8", "out.u32"):
            os.remove(os.path.join(self.tmp, fn))
        return out

    def simplify(self, lod, tmax):
        soft, hard = WOOD_SHARE[0] * tmax, WOOD_SHARE[1] * tmax
        err = WOOD_ERR[lod] * self.pdiag
        info = {"kind": "wood", "islands": self.n}
        # the trunk and main branches must survive: everything at least a quarter as thick as the thickest piece
        required = self.thick >= 0.25 * self.thick.max()
        for attempt in range(8):
            k = round(err, 9)
            if k not in self._cache:
                self._cache[k] = self._run(err)
            idx = self._cache[k]
            isl = self.vlab[self.wv[idx[:, 0]]]
            cnt = np.bincount(isl, minlength=self.n)
            need = int(cnt[required].sum())
            if need <= hard or attempt == 7:
                break
            err *= 1.5  # even the trunk does not fit: this LOD has to be coarser than the nominal cap
        cum = np.cumsum(cnt[self.rank])
        limit = soft if need <= soft else hard
        nkeep = max(int(np.searchsorted(cum, limit, side="right")), 1)
        kept = np.zeros(self.n, dtype=bool); kept[self.rank[:nkeep]] = True
        idx = idx[kept[isl]]
        used = np.unique(idx)
        remap = np.zeros(len(self.wv), np.int64); remap[used] = np.arange(len(used))
        # material per output triangle: look up through the island (wood islands are single-material in practice)
        isl_mat = np.zeros(self.n, np.int32)
        isl_mat[self.flab] = self.fm
        out = Soup(self.soup.P[self.wv[used]].copy(), remap[idx].astype(np.int32), self.wuv[idx], self.wn[idx],
                   isl_mat[isl[kept[isl]]])
        kept_n = int((cnt[kept] > 0).sum())
        info.update(tris=[self.tris, out.ntris], errorM=round(err, 5), errorFrac=round(err / self.pdiag, 5),
                    keptIslands=kept_n, minThicknessM=round(float(self.thick[self.rank[nkeep - 1]]), 4),
                    allAtCap=int(cnt.sum()), trunk=need)
        return out, info


def meshopt_decimate(soup, target, tmp_dir):
    """Target-count simplification with meshoptimizer (opt-in per asset, `"simplifier": "meshopt"` in assets.json):
    collapses onto existing vertices and keeps UV seams, which suits thin double-walled shells and assemblies of
    many small solids better than Blender's collapse."""
    if soup.ntris <= target:
        return soup
    w = Wood(soup, float(np.linalg.norm(soup.P.max(0) - soup.P.min(0))), tmp_dir)
    os.makedirs(tmp_dir, exist_ok=True)
    with open(os.path.join(tmp_dir, "meta.json"), "w") as f:
        json.dump({"nverts": len(w.wv), "ntris": len(w.widx), "bins": [1e9], "targets": [int(target)]}, f)
    soup.P[w.wv].astype(np.float32).tofile(os.path.join(tmp_dir, "pos.f32"))
    w.widx.tofile(os.path.join(tmp_dir, "idx.u32"))
    np.zeros(len(w.widx), np.uint8).tofile(os.path.join(tmp_dir, "bin.u8"))
    import subprocess
    subprocess.run(["node", os.path.join(HERE, "simplify_wood.mjs"), tmp_dir], check=True, cwd=ROOT)
    idx = np.fromfile(os.path.join(tmp_dir, "out.u32"), dtype=np.uint32).reshape(-1, 3)
    for fn in ("pos.f32", "idx.u32", "bin.u8", "out.u32"):
        os.remove(os.path.join(tmp_dir, fn))
    # material per output triangle: every original triangle's material is known per wedge vertex only if
    # materials do not share wedge vertices; they share positions at most, so look it up via the first corner
    vm = np.zeros(len(w.wv), np.int32)
    vm[w.widx.ravel()] = np.repeat(soup.M, 3)
    used = np.unique(idx)
    remap = np.zeros(len(w.wv), np.int64); remap[used] = np.arange(len(used))
    out = Soup(soup.P[w.wv[used]].copy(), remap[idx].astype(np.int32), w.wuv[idx], w.wn[idx], vm[idx[:, 0]])
    return trim_islands(out, target) if out.ntris > target else out


# ------------------------------------------------------------------------------------------- part model
class Part:
    def __init__(self, name, soup, category, alpha_mats, seed, alpha_imgs=None, tmp_dir=None, color_imgs=None):
        self.name, self.category = name, category
        self.src = soup
        self.tris = soup.ntris
        self.structural = None
        self.clutter = []
        self.wood = None
        plant = category in PLANT_CATS
        self.rest = soup
        self.tmp_dir = tmp_dir
        self.simplifier = None
        if not plant:
            self.structural = soup
            return
        if category == "tree":
            # wood = opaque geometry whose form is a tube (bark materials, or the opaque part of a shared atlas)
            pdiag = float(np.linalg.norm(soup.P.max(0) - soup.P.min(0)))
            wood_mask = np.zeros(soup.ntris, dtype=bool)
            n, vlab, flab, area, thick, idiag = island_shape(soup)
            tarea = soup.area()
            for m in np.unique(soup.M):
                fm = soup.M == m
                img = (alpha_imgs or {}).get(int(m))
                opaque = 1.0
                uvc = soup.UV[fm].mean(1)
                asum = max(tarea[fm].sum(), 1e-20)
                if img is not None:
                    H, W = img.shape
                    x = np.clip(((uvc[:, 0] % 1.0) * W).astype(int), 0, W - 1)
                    y = np.clip(((1.0 - (uvc[:, 1] % 1.0)) * H).astype(int), 0, H - 1)
                    opaque = float((img[y, x] * tarea[fm]).sum() / asum)
                # leaves are green, bark is not: mean base colour over the material's triangles
                green = False
                rgb = (0, 0, 0)
                cimg = (color_imgs or {}).get(int(m))
                if cimg is not None:
                    H, W = cimg.shape[:2]
                    x = np.clip(((uvc[:, 0] % 1.0) * W).astype(int), 0, W - 1)
                    y = np.clip(((1.0 - (uvc[:, 1] % 1.0)) * H).astype(int), 0, H - 1)
                    rgb = (cimg[y, x].astype(np.float64) * tarea[fm][:, None]).sum(0) / asum
                    green = bool(rgb[1] > 1.04 * rgb[0] and rgb[1] > 1.04 * rgb[2])
                isl = np.unique(flab[fm])
                tub = thick[isl] / np.sqrt(np.maximum(area[isl], 1e-20))   # ~0 flat, 0.1-0.3 tubes
                wsum = max(area[isl].sum(), 1e-20)
                tub_w = float((tub * area[isl]).sum() / wsum)
                # bark materials are opaque; in a shared atlas the wood is the opaque, non-green, non-flat geometry
                is_wood = not green and (int(m) not in alpha_mats or (opaque > 0.97 and tub_w > 0.03))
                log(f"tree material {int(m)}: tris={int(fm.sum())} islands={len(isl)} alpha={int(m) in alpha_mats} "
                    f"opaque={opaque:.3f} tubularity={tub_w:.3f} rgb={[int(v) for v in rgb]} -> {'wood' if is_wood else 'foliage'}")
                if is_wood:
                    wood_mask |= fm
            if wood_mask.any():
                self.wood = Wood(soup.subset(wood_mask), pdiag, tmp_dir)
                if wood_mask.all():
                    self.rest = None
                    return
                soup = soup.subset(~wood_mask)
                self.rest = soup
        n, vlab, flab = face_islands(soup)
        itris = np.bincount(flab, minlength=n)
        # islands that are large relative to the part (big leaves, soil discs, stems) are never dropped / scaled
        imn = np.full((n, 3), np.inf); imx = np.full((n, 3), -np.inf)
        np.minimum.at(imn, vlab, soup.P); np.maximum.at(imx, vlab, soup.P)
        idiag = np.linalg.norm(imx - imn, axis=1)
        pdiag = float(np.linalg.norm(soup.P.max(0) - soup.P.min(0)))
        struct_mask = np.ones(soup.ntris, dtype=bool)
        for m in np.unique(soup.M):
            fm = soup.M == m
            isl = np.unique(flab[fm])
            if len(isl) < 12:
                continue
            it = itris[isl]
            med = np.median(it)
            small = isl[idiag[isl] <= 0.25 * pdiag]
            if len(small) < 12:
                continue
            small_flag = np.zeros(n, dtype=bool); small_flag[small] = True
            cm = fm & small_flag[flab]
            struct_mask &= ~cm
            is_alpha = int(m) in alpha_mats
            by_size = (category == "tree") and not is_alpha
            self.clutter.append(Clutter(soup.subset(cm), is_alpha, by_size, seed + int(m) * 7919, pdiag,
                                        (alpha_imgs or {}).get(int(m))))
        self.structural = soup.subset(struct_mask) if struct_mask.any() else None
        self.struct_area = float(self.structural.area().sum()) if self.structural is not None else 0.0
        self.rest = soup

    def build_lod(self, target, lod, tmax=None):
        tmax = max(tmax or target, target)
        if self.wood is None:
            if target >= self.tris:
                return self.src, {"reused": True}
            return self._build_groups(self.rest, target, lod)
        if tmax >= self.tris:
            return self.src, {"reused": True}
        # trees: the wood takes what it needs under its error cap, the foliage absorbs the reduction
        w, winfo = self.wood.simplify(lod, tmax)
        if self.rest is None:
            return w, {"groups": [winfo]}
        rest_target = int(min(max(target - w.ntris, 0.6 * target), tmax - w.ntris))
        if rest_target >= self.rest.ntris:
            return concat([w, self.rest]), {"groups": [winfo, {"kind": "foliage", "reused": True}]}
        o, info = self._build_groups(self.rest, rest_target, lod)
        kf = min([g.get("keepFrac", 1.0) for g in info.get("groups", [])] or [1.0])
        if kf < 0.15 and tmax - w.ntris > 1.1 * rest_target:
            # the canopy would be thinned to under 15 % of its leaves: use the LOD's maximum budget
            o, info = self._build_groups(self.rest, int(tmax - w.ntris), lod)
            info["foliageAtMax"] = True
        info.setdefault("groups", []).insert(0, winfo)
        return concat([w, o]), info

    def _build_groups(self, src, target, lod):
        if not self.clutter:
            if self.simplifier == "meshopt":
                return meshopt_decimate(src, target, self.tmp_dir), {"simplifier": "meshopt"}
            return decimate_to(src, target), {}
        floors = ISLAND_FLOOR[self.category]
        groups = []  # (kind, obj, tris, area)
        if self.structural is not None:
            groups.append(("S", self.structural, self.structural.ntris, self.struct_area))
        for c in self.clutter:
            groups.append(("C", c, c.tris, c.area_total))
        tt = sum(g[2] for g in groups); ta = sum(g[3] for g in groups) or 1.0
        # mild reductions stay proportional to the source density; heavy ones follow surface area
        a = 0.9 * min(0.85, 1.0 - min(1.0, target / max(src.ntris, 1)))
        w = np.array([max(g[2] / tt, 1e-9) ** (1 - a) * max(g[3] / ta, 1e-9) ** a for g in groups])
        if groups[0][0] == "S":
            w[0] *= 1.0 + a  # silhouettes of trunks / pots matter more than their area share suggests
        cap = np.array([g[2] for g in groups], dtype=np.float64)
        alloc = np.zeros(len(groups))
        free = np.ones(len(groups), dtype=bool)
        remaining = float(target)
        for _ in range(8):
            if not free.any() or remaining <= 0:
                break
            share = remaining * w * free / (w * free).sum()
            over = free & (alloc + share >= cap)
            if not over.any():
                alloc += share
                break
            remaining -= (cap[over] - alloc[over]).sum()
            alloc[over] = cap[over]
            free &= ~over
        out, info = [], {"groups": []}
        # structural geometry first; whatever it really ends up using is taken off the clutter's share
        remaining = float(target)
        if groups[0][0] == "S":
            g, a = groups[0], alloc[0]
            o = decimate_to(g[1], max(int(a), 16))
            if o.ntris > max(a * 1.1, 16) and o.ntris > 0.6 * target and len(groups) > 1:
                # the decimator hit its topological floor (bundles of thin stems): shed the smallest pieces
                o = trim_islands(o, int(0.6 * target))
            elif len(groups) == 1 and o.ntris > target:
                o = trim_islands(o, target)
            info["groups"].append({"kind": "structural", "tris": [g[2], o.ntris]})
            out.append(o)
            remaining = max(0.0, target - o.ntris)
            rest = list(zip(groups[1:], alloc[1:]))
        else:
            rest = list(zip(groups, alloc))
        tot = sum(a for _, a in rest) or 1.0
        for g, a in rest:
            c = g[1]
            # tree twigs are thinned, not grown; petals / pebbles may grow a little
            cap_s = SCALE_CAP_ALPHA[lod] if c.alpha else (1.0 if self.category == "tree" else 2.0)
            o, keep, scale = c.reduce(min(c.tris, a * remaining / tot), lod, floors[lod], cap_s)
            info["groups"].append({"kind": "clutter", "alpha": c.alpha, "islands": c.n, "medianTris": c.median, "cards": c.used_cards,
                                   "tris": [c.tris, o.ntris], "keepFrac": round(keep, 4), "scale": round(scale, 3)})
            out.append(o)
        return concat(out), info


# ------------------------------------------------------------------------------------------------ main
def cluster_objects(objs, boxes):
    n = len(objs)
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(n):
        for j in range(i + 1, n):
            (a0, a1), (b0, b1) = boxes[i], boxes[j]
            ox = min(a1[0], b1[0]) - max(a0[0], b0[0])
            oy = min(a1[1], b1[1]) - max(a0[1], b0[1])
            if ox <= 0 or oy <= 0:
                continue
            small = min((a1[0] - a0[0]) * (a1[1] - a0[1]), (b1[0] - b0[0]) * (b1[1] - b0[1]))
            if small <= 1e-12 or ox * oy / small > 0.3:
                parent[find(i)] = find(j)
    groups = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(i)
    return list(groups.values())


def split_by_footprint(s, min_share=0.08):
    """Split one mesh that holds several separate plants into per-plant soups: label the occupied cells of a
    top-view grid, keep the big blobs as plants and hand every loose island to the blob it mostly lies in
    (strays go to the nearest plant).  Returns a list of soups ordered along x (a single soup if nothing splits)."""
    from scipy import ndimage
    n, vlab, flab = face_islands(s)
    lo, hi = s.P.min(0)[:2], s.P.max(0)[:2]
    cell = max(float((hi - lo).max()) / 200.0, 1e-6)
    ij = ((s.P[:, :2] - lo) / cell).astype(int)
    grid = np.zeros((ij[:, 0].max() + 1, ij[:, 1].max() + 1), dtype=bool)
    grid[ij[:, 0], ij[:, 1]] = True
    lab, k = ndimage.label(grid, structure=np.ones((3, 3)))
    vblob = lab[ij[:, 0], ij[:, 1]] - 1
    share = np.bincount(vblob, minlength=k) / len(vblob)
    main = np.flatnonzero(share >= min_share)
    if len(main) < 2:
        return [s]
    # island -> blob holding most of its vertices
    votes = coo_matrix((np.ones(len(vblob)), (vlab, vblob)), shape=(n, k)).toarray()
    iblob = votes.argmax(1)
    cen = np.stack([np.bincount(vblob, weights=s.P[:, d], minlength=k) / np.maximum(np.bincount(vblob, minlength=k), 1) for d in range(2)], 1)
    cnt = np.maximum(np.bincount(vlab, minlength=n), 1)
    icen = np.stack([np.bincount(vlab, weights=s.P[:, d], minlength=n) / cnt for d in range(2)], 1)
    is_main = np.zeros(k, dtype=bool); is_main[main] = True
    near = main[np.argmin(((icen[:, None, :] - cen[main][None, :, :]) ** 2).sum(-1), axis=1)]
    owner = np.where(is_main[iblob], iblob, near)
    order = main[np.argsort(cen[main][:, 0], kind="stable")]
    return [s.subset(owner[flab] == b) for b in order]


def strip_lod(name):
    import re
    return re.sub(r"[_\.]LOD\d+$", "", re.sub(r"\.\d{3}$", "", name))


def main(aid):
    t0 = time.time()
    spec = CFG["models"][aid]
    category = spec["category"]
    budgets = spec.get("lods", CFG["categories"][category]["lods"])
    # trees may exceed the nominal budget up to `lodsMax` when their wood needs it
    budgets_max = spec.get("lodsMax", CFG["categories"][category].get("lodsMax", budgets))
    src_dir = os.path.join(ROOT, "assets-src", aid)
    out_dir = os.path.join(ROOT, "assets-src", ".build", aid)
    os.makedirs(out_dir, exist_ok=True)
    gltf = json.load(open(os.path.join(src_dir, "model.gltf")))
    alpha_names = {m["name"] for m in gltf["materials"] if m.get("alphaMode", "OPAQUE") != "OPAQUE"}

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(src_dir, "model.gltf"), merge_vertices=True)
    objs = sorted([o for o in bpy.data.objects if o.type == "MESH" and len(o.data.polygons)], key=lambda o: o.name)
    if not objs:
        raise RuntimeError("no mesh objects")

    # global material table (by Blender material; names match the source glTF)
    mats = []
    soups = []
    for o in objs:
        me = o.data
        if any(p.loop_total != 3 for p in me.polygons):
            import bmesh
            bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(me); bm.free()
        idx_map = []
        for slot in o.material_slots:
            mat = slot.material
            if mat is None:
                mat = bpy.data.materials.get("__default__") or bpy.data.materials.new("__default__")
            if mat not in mats:
                mats.append(mat)
            idx_map.append(mats.index(mat))
        if not idx_map:
            mat = bpy.data.materials.get("__default__") or bpy.data.materials.new("__default__")
            if mat not in mats:
                mats.append(mat)
            idx_map = [mats.index(mat)]
        s = mesh_to_soup(me, idx_map, o.matrix_world)
        soups.append(s)
        log(f"object {o.name}: verts={len(s.P)} tris={s.ntris} v/t={len(s.P)/max(s.ntris,1):.2f}")
    alpha_mats = {i for i, m in enumerate(mats) if strip_lod(m.name) in alpha_names or m.name in alpha_names}
    onames = [strip_lod(o.name) for o in objs]
    if spec.get("splitByFootprint"):
        # one source mesh holding several plants (assets.json opt-in): treat every plant as its own object
        ns, nn = [], []
        for s, nm in zip(soups, onames):
            pieces = split_by_footprint(s)
            log(f"split {nm} by footprint -> {[p.ntris for p in pieces]} tris")
            for j, piece in enumerate(pieces):
                ns.append(piece); nn.append(f"{nm}_{chr(97 + j)}" if len(pieces) > 1 else nm)
        soups, onames = ns, nn

    # alpha / opacity maps (same pairing rule as post_model.mjs): `<prefix>_alpha` <-> `<id>_<prefix>_diff_*`
    alpha_imgs = {}
    color_imgs = {}
    extra = os.path.join(src_dir, "extra")
    if category in PLANT_CATS:
        from PIL import Image
        import re
        amaps = [(re.sub(r"_?(alpha|opacity)$", "", os.path.splitext(f)[0], flags=re.I), os.path.join(extra, f))
                 for f in (sorted(os.listdir(extra)) if os.path.isdir(extra) else []) if re.search(r"(alpha|opacity)\.(png|jpg)$", f, re.I)]
        by_name = {m["name"]: m for m in gltf["materials"]}
        for i, m in enumerate(mats):
            src = by_name.get(m.name) or by_name.get(strip_lod(m.name))
            try:
                tex = src["pbrMetallicRoughness"]["baseColorTexture"]["index"]
                base = os.path.basename(gltf["images"][gltf["textures"][tex]["source"]]["uri"]).lower()
            except Exception:
                continue
            best = None
            for prefix, path in amaps:
                expect = f"{aid}_{prefix + '_' if prefix else ''}diff".lower()
                if base.startswith(expect) and (best is None or len(prefix) > len(best[0])):
                    best = (prefix, path)
            if category == "tree":
                try:
                    uri = gltf["images"][gltf["textures"][tex]["source"]]["uri"]
                    color_imgs[i] = np.asarray(Image.open(os.path.join(src_dir, uri)).convert("RGB").resize((256, 256)))
                except Exception as e:
                    log(f"no base colour image for material {m.name}: {e}")
            if best:
                img = np.asarray(Image.open(best[1]).convert("L"))
                if (img < 128).mean() > 0.005:
                    alpha_imgs[i] = (img >= 128)
                    alpha_mats.add(i)

    # re-origin: centre of footprint at x=y=0 (Blender is Z-up here), lowest point at z=0
    allP = np.concatenate([s.P for s in soups])
    mn, mx = allP.min(0), allP.max(0)
    offset = np.array([-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2]])
    for s in soups:
        s.P = s.P + offset
    del allP
    boxes = [(s.P.min(0), s.P.max(0)) for s in soups]
    # objects that overlap in plan belong to one thing (barrel + lid); `partsByObject` keeps every object apart
    clusters = [[i] for i in range(len(soups))] if spec.get("partsByObject") else cluster_objects(soups, boxes)
    clusters.sort(key=lambda c: min(onames[i] for i in c))
    seed = zlib.crc32(aid.encode())
    parts = []
    for k, c in enumerate(clusters):
        names = [onames[i] for i in c]
        if len(clusters) == 1:
            pname = aid
        elif len(c) == 1:
            pname = names[0]
        else:
            tails = {n.split("_")[-1] for n in names}
            pname = f"{aid}_{tails.pop()}" if len(tails) == 1 else f"{aid}_part{k + 1:02d}"
        soup = concat([soups[i] for i in c]) if len(c) > 1 else soups[c[0]]
        parts.append(Part(pname, soup, category, alpha_mats, seed + k, alpha_imgs, os.path.join(out_dir, f"tmp_wood_{k}"), color_imgs))
        p = parts[-1]
        p.simplifier = spec.get("simplifier")
        log(f"part {pname}: objects={names} tris={p.tris} wood={p.wood.tris if p.wood else 0} structural={p.structural.ntris if p.structural is not None else 0} "
            f"clutter={[(c2.n, c2.tris, c2.median, 'alpha' if c2.alpha else 'opaque') for c2 in p.clutter]}")
    exclude = set(spec.get("excludeParts", []))
    if exclude:
        log(f"excluding parts {sorted(exclude)}")
        parts = [p for p in parts if p.name not in exclude]
    names = [p.name for p in parts]
    if len(set(names)) != len(names):
        for k, p in enumerate(parts):
            p.name = f"{p.name}_{k + 1:02d}"
    del soups

    src_tris = sum(p.tris for p in parts)
    # clear the imported objects (keep materials)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)

    scene = bpy.context.scene
    lod_stats = []
    prev = {}
    for lod, budget_nom in enumerate(budgets):
        budget = max(budgets_max[lod], budget_nom) if any(p.wood is not None for p in parts) else budget_nom
        empty = bpy.data.objects.new(f"LOD{lod}", None)
        scene.collection.objects.link(empty)
        # build every part; shrink the targets and retry if the total overshoots the budget
        shrink = 1.0
        for attempt in range(6):
            built = []
            for p in parts:
                tmax = int(math.floor(budget * shrink * p.tris / src_tris)) if src_tris > budget else p.tris
                target = int(math.floor(budget_nom * shrink * p.tris / src_tris)) if src_tris > budget_nom else p.tris
                if p.wood is None:
                    tmax = target
                if tmax >= p.tris:
                    built.append((p, None, {"reused": True}, target))
                else:
                    soup, info = p.build_lod(target, lod, tmax)
                    if info.get("reused"):
                        soup = None
                    built.append((p, soup, info, target))
            total = sum(p.tris if soup is None else soup.ntris for p, soup, _, _ in built)
            if total <= budget:
                break
            log(f"LOD{lod} attempt {attempt}: {total} > {budget}; " + json.dumps([(p.name, i.get('groups')) for p, s_, i, t in built])[:1500])
            shrink *= 0.985 * budget / total
        if total > budget:
            raise RuntimeError(f"LOD{lod}: could not meet budget {budget} (got {total})")
        infos = {}
        for p, soup, info, target in built:
            if soup is None and (p.name, "full") in prev:
                me = prev[(p.name, "full")]
            else:
                full = soup is None
                soup = p.src if full else soup
                me = soup_to_mesh(soup, f"{p.name}_LOD{lod}")
                used = [int(i) for i in np.unique(soup.M)]
                remap = np.zeros(len(mats), np.int32)
                for j, i in enumerate(used):
                    me.materials.append(mats[i]); remap[i] = j
                me.polygons.foreach_set("material_index", remap[soup.M])
                me.update()
                if full:
                    prev[(p.name, "full")] = me
            ob = bpy.data.objects.new(f"{p.name}_LOD{lod}", me)
            ob.parent = empty
            scene.collection.objects.link(ob)
            infos[p.name] = dict(info, tris=len(me.polygons), target=target)
        lod_stats.append({"lod": lod, "budget": budget, "tris": total, "parts": infos})
        log(f"LOD{lod}: budget={budget} tris={total} {json.dumps(infos)[:900]}")

    stage = os.path.join(out_dir, "stage.glb")
    bpy.ops.export_scene.gltf(filepath=stage, export_format="GLB", export_yup=True, export_apply=False,
                              export_texcoords=True, export_normals=True, export_tangents=False,
                              export_materials="EXPORT", export_image_format="AUTO", export_animations=False,
                              export_skins=False, export_morph=False, export_cameras=False, export_lights=False,
                              export_extras=False, export_vertex_color="NONE", export_attributes=False,
                              use_selection=False)
    eff = [b["budget"] for b in lod_stats]
    meta = {"id": aid, "category": category, "sourceTris": int(src_tris), "budgets": eff, "budgetTargets": budgets,
            "parts": [p.name for p in parts], "lods": lod_stats,
            "materials": [m.name for m in mats], "seconds": round(time.time() - t0, 1)}
    with open(os.path.join(out_dir, "stage.json"), "w") as f:
        json.dump(meta, f, indent=1)
    log(f"done {aid} in {time.time() - t0:.1f}s -> {stage} ({os.path.getsize(stage)/1e6:.1f} MB)")
    print("STAGE_OK")


if __name__ == "__main__":
    main(sys.argv[1])

#!/usr/bin/env python3
"""Sanity renders: Cycles/CPU previews of LOD0 and LOD2 of the *final* assets (decoded preview GLBs).

Usage: python3 -I tools/art/render_preview.py <preview_glb_dir> <out_dir> <id> [id ...]
       python3 -I tools/art/render_preview.py --sheets <out_dir> <sheet_dir>      (assemble contact sheets)
       python3 -I tools/art/render_preview.py --closeup <preview_glb_dir> <out_dir> <tree id> ...
                                              (trunk close-ups of LOD0 / LOD1: <id>_trunk_lod0.png, _lod1.png)
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SIZE = 384
SAMPLES = 24


def render(glb_dir, out_dir, ids, closeup=False):
    import bpy
    from mathutils import Vector
    os.makedirs(out_dir, exist_ok=True)
    for aid in ids:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        bpy.ops.import_scene.gltf(filepath=os.path.join(glb_dir, f"{aid}.glb"))
        lods = {o.name: o for o in scene.objects if o.type == "EMPTY" and o.parent is None}
        meshes = {k: [c for c in v.children_recursive if c.type == "MESH"] for k, v in lods.items()}
        frame = meshes["LOD0"]
        if len(frame) > 1:  # sets: frame the largest part (its neighbours stay visible around it)
            frame = [max(frame, key=lambda o: o.dimensions.length)]
        pts = [o.matrix_world @ Vector(c) for o in frame for c in o.bound_box]
        mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        centre = (mn + mx) / 2
        radius = max((mx - mn).length / 2, 1e-3)
        # ground plane at z=0 (shows floating origins / bad scale), neutral sky + sun
        bpy.ops.mesh.primitive_plane_add(size=radius * 40, location=(0, 0, 0))
        ground = bpy.context.active_object
        gm = bpy.data.materials.new("ground"); gm.use_nodes = True
        bsdf = gm.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (0.3, 0.3, 0.3, 1); bsdf.inputs["Roughness"].default_value = 0.9
        ground.data.materials.append(gm)
        world = bpy.data.worlds.new("w"); world.use_nodes = True
        bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.75, 0.8, 0.88, 1); bg.inputs[1].default_value = 0.55
        scene.world = world
        sun = bpy.data.lights.new("sun", "SUN"); sun.energy = 2.2; sun.angle = math.radians(3)
        so = bpy.data.objects.new("sun", sun); scene.collection.objects.link(so)
        so.rotation_euler = (math.radians(50), 0, math.radians(35))
        cam = bpy.data.cameras.new("cam"); cam.lens = 60; cam.sensor_width = 36
        co = bpy.data.objects.new("cam", cam); scene.collection.objects.link(co); scene.camera = co
        fov = 2 * math.atan(18 / 60)
        dist = radius / math.sin(fov / 2) * 1.02
        d = Vector((1.0, -1.25, 0.62)).normalized()
        co.location = centre + d * dist
        co.rotation_euler = (centre - co.location).to_track_quat("-Z", "Y").to_euler()
        cam.clip_start = dist / 100; cam.clip_end = dist * 20
        if closeup:
            # trunk check for trees: camera 2 m from the trunk base, 1.5 m above the ground
            import numpy as np
            low = []
            for o in meshes["LOD0"]:
                co_ = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get("co", co_)
                co_ = co_.reshape(-1, 3)
                A = np.array(o.matrix_world)
                co_ = co_ @ A[:3, :3].T + A[:3, 3]
                if o in frame:
                    low.append(co_[co_[:, 2] < 0.3])
            low = np.concatenate(low)
            base = Vector((float(np.median(low[:, 0])), float(np.median(low[:, 1])), 0.0))
            cam.lens = 28
            dh = Vector((1.0, -1.25, 0.0)).normalized()
            co.location = base + dh * 2.0 + Vector((0, 0, 1.5))
            look = base + Vector((0, 0, 1.35))
            co.rotation_euler = (look - co.location).to_track_quat("-Z", "Y").to_euler()
            cam.clip_start = 0.02; cam.clip_end = 200
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = SAMPLES
        scene.cycles.use_adaptive_sampling = False
        scene.cycles.max_bounces = 4
        scene.cycles.transparent_max_bounces = 24
        try:
            scene.cycles.use_denoising = True
        except Exception:
            pass
        size = 640 if closeup else SIZE
        scene.render.resolution_x = size; scene.render.resolution_y = size; scene.render.resolution_percentage = 100
        scene.render.threads_mode = "FIXED"; scene.render.threads = 4
        scene.view_settings.view_transform = "Standard"
        scene.render.image_settings.file_format = "PNG"
        tris = {k: sum(len(o.data.polygons) for o in v) for k, v in meshes.items()}
        for lod in (("LOD0", "LOD1") if closeup else ("LOD0", "LOD2")):
            for k, v in meshes.items():
                for o in v:
                    o.hide_render = k != lod
            scene.render.filepath = os.path.join(out_dir, f"{aid}_{'trunk_' if closeup else ''}{lod.lower()}.png")
            bpy.ops.render.render(write_still=True)
        if closeup:
            print(f"[closeup] {aid}", flush=True)
            continue
        with open(os.path.join(out_dir, f"{aid}.json"), "w") as f:
            json.dump({"tris": tris, "size": [round(v, 3) for v in (mx - mn)]}, f)
        print(f"[preview] {aid} {tris}", flush=True)


def sheets(out_dir, sheet_dir):
    from PIL import Image, ImageDraw
    cfg = json.load(open(os.path.join(HERE, "assets.json")))
    ids = [i for i in cfg["models"] if os.path.exists(os.path.join(out_dir, f"{i}_lod0.png"))]
    os.makedirs(sheet_dir, exist_ok=True)
    per, cols, cell, lab = 8, 4, SIZE, 30
    paths = []
    for s in range(0, len(ids), per):
        chunk = ids[s:s + per]
        rows = (len(chunk) * 2 + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cell, rows * (cell + lab)), (20, 20, 20))
        d = ImageDraw.Draw(sheet)
        for i, aid in enumerate(chunk):
            meta = json.load(open(os.path.join(out_dir, f"{aid}.json")))
            for j, lod in enumerate(("lod0", "lod2")):
                k = i * 2 + j
                x, y = (k % cols) * cell, (k // cols) * (cell + lab)
                sheet.paste(Image.open(os.path.join(out_dir, f"{aid}_{lod}.png")).convert("RGB"), (x, y))
                d.text((x + 4, y + cell + 2), f"{aid} {lod.upper()}", fill=(255, 255, 255))
                d.text((x + 4, y + cell + 15), f"{meta['tris'][lod.upper()]} tris  {meta['size'][0]}x{meta['size'][1]}x{meta['size'][2]} m", fill=(170, 200, 255))
        p = os.path.join(sheet_dir, f"sheet_{s // per + 1:02d}.png")
        sheet.save(p)
        paths.append(p)
    print("\n".join(paths))


if __name__ == "__main__":
    if sys.argv[1] == "--sheets":
        sheets(sys.argv[2], sys.argv[3])
    elif sys.argv[1] == "--closeup":
        render(sys.argv[2], sys.argv[3], sys.argv[4:], closeup=True)
    else:
        render(sys.argv[1], sys.argv[2], sys.argv[3:])

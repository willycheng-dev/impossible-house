#!/usr/bin/env python3
"""Tonemap a Poly Haven HDRI into an LDR equirect sky panorama (WebP, sRGB).

Usage: python3 -I tools/art/build_sky.py   (writes public/art/sky/<id>.webp + prints a JSON manifest entry)
"""
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CFG = json.load(open(os.path.join(HERE, "assets.json")))


def read_hdr(path):
    """Minimal Radiance RGBE (.hdr) reader -> float32 HxWx3 (linear)."""
    with open(path, "rb") as f:
        data = f.read()
    pos = data.index(b"\n\n") + 2
    eol = data.index(b"\n", pos)
    parts = data[pos:eol].split()
    assert parts[0] == b"-Y" and parts[2] == b"+X", parts
    h, w = int(parts[1]), int(parts[3])
    pos = eol + 1
    buf = np.frombuffer(data, dtype=np.uint8)
    out = np.empty((h, w, 4), dtype=np.uint8)
    for y in range(h):
        if not (buf[pos] == 2 and buf[pos + 1] == 2 and (int(buf[pos + 2]) << 8 | int(buf[pos + 3])) == w):
            raise ValueError("only new-style RLE scanlines are supported")
        pos += 4
        for c in range(4):
            x = 0
            row = out[y, :, c]
            while x < w:
                n = int(buf[pos]); pos += 1
                if n > 128:
                    n -= 128
                    row[x:x + n] = buf[pos]; pos += 1
                else:
                    row[x:x + n] = buf[pos:pos + n]; pos += n
                x += n
    e = out[..., 3].astype(np.int32)
    scale = np.where(e > 0, np.ldexp(1.0, e - 136), 0.0).astype(np.float32)
    return out[..., :3].astype(np.float32) * scale[..., None]


def tonemap(rgb, exposure, white=6.0, saturation=1.0):
    """Luminance-based extended Reinhard with gentle desaturation toward white, then sRGB OETF."""
    rgb = rgb * exposure
    lum = (rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))[..., None]
    if saturation != 1.0:
        rgb = np.clip(lum + (rgb - lum) * saturation, 0.0, None)
    ld = lum * (1.0 + lum / (white * white)) / (1.0 + lum)
    scale = np.where(lum > 1e-8, ld / np.maximum(lum, 1e-8), 0.0)
    out = rgb * scale
    # channels that still exceed 1 (sun, saturated blues) are pulled toward the luminance
    over = np.clip(out.max(axis=-1, keepdims=True) - 1.0, 0.0, None)
    t = over / (over + 0.25)
    out = out * (1 - t) + np.clip(ld, 0, 1) * t
    out = np.clip(out, 0.0, 1.0)
    return np.where(out <= 0.0031308, out * 12.92, 1.055 * np.power(out, 1 / 2.4) - 0.055)


def main():
    result = {}
    for aid, spec in CFG.get("skies", {}).items():
        info = json.load(open(os.path.join(ROOT, "assets-src", aid, "_info.json")))
        src = os.path.join(ROOT, "assets-src", aid, f"{aid}_{spec.get('sourceRes', '4k')}.hdr")
        rgb = read_hdr(src)
        h, w, _ = rgb.shape
        lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
        # exposure key: solid-angle weighted median luminance of the upper hemisphere
        upper = lum[: h // 2]
        wts = np.cos(np.linspace(np.pi / 2, 0, h // 2, endpoint=False))[:, None] * np.ones((1, w))
        order = np.argsort(upper, axis=None)
        cw = np.cumsum(wts.ravel()[order])
        median = float(upper.ravel()[order][np.searchsorted(cw, cw[-1] / 2)])
        exposure = spec.get("key", 0.4) / median
        ldr = tonemap(rgb, exposure, saturation=spec.get("saturation", 1.0))
        img = Image.fromarray((ldr * 255.0 + 0.5).astype(np.uint8), "RGB")
        pw, ph = spec.get("px", [4096, 2048])
        if img.size != (pw, ph):
            img = img.resize((pw, ph), Image.LANCZOS)
        out_dir = os.path.join(ROOT, "public", "art", "sky")
        os.makedirs(out_dir, exist_ok=True)
        rel = f"sky/{aid}.webp"
        out = os.path.join(ROOT, "public", "art", rel)
        img.save(out + ".tmp", "WEBP", quality=spec.get("quality", 86), method=6)
        os.replace(out + ".tmp", out)
        clipped = float((ldr.min(axis=-1) >= 0.999).mean())
        print(f"sky {aid}: median upper lum {median:.3f}, exposure {exposure:.3f}, clipped {clipped*100:.3f}% -> {os.path.getsize(out)} bytes", file=sys.stderr)
        result[aid] = {"source": f"https://polyhaven.com/a/{aid}", "authors": list(info.get("authors", {}).keys()),
                       "license": "CC0-1.0", "file": rel, "px": [pw, ph], "bytes": os.path.getsize(out),
                       "exposure": round(exposure, 4), "tonemap": "reinhard-extended(white=6)+sRGB"}
    print(json.dumps(result))


if __name__ == "__main__":
    main()

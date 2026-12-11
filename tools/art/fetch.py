#!/usr/bin/env python3
"""Download Poly Haven (CC0) sources listed in tools/art/assets.json into assets-src/<id>/.

Usage: python3 -I tools/art/fetch.py [--only textures|hdris|skies|models] [id ...]
Cached files (matching size) are skipped. Only api.polyhaven.com / dl.polyhaven.org are contacted.
"""
import concurrent.futures as cf
import hashlib
import json
import os
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(ROOT, "assets-src")
CFG = json.load(open(os.path.join(HERE, "assets.json")))
UA = CFG["userAgent"]
RES = CFG["resolution"]
ALLOWED = {"api.polyhaven.com", "dl.polyhaven.org"}


def http_get(url, timeout=120):
    host = urllib.parse.urlparse(url).hostname
    if host not in ALLOWED:
        raise RuntimeError(f"host not allowed: {host}")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    last = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
    raise RuntimeError(f"GET {url} failed: {last}")


def api_json(kind, aid):
    d = os.path.join(SRC, aid)
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, f"_{kind}.json")
    if os.path.exists(p):
        return json.load(open(p))
    data = http_get(f"https://api.polyhaven.com/{kind}/{urllib.parse.quote(aid)}")
    obj = json.loads(data)
    with open(p + ".tmp", "wb") as f:
        f.write(data)
    os.replace(p + ".tmp", p)
    return obj


def safe_join(base, rel):
    rel = rel.replace("\\", "/")
    out = os.path.normpath(os.path.join(base, rel))
    if not (out + os.sep).startswith(os.path.abspath(base) + os.sep):
        raise RuntimeError(f"unsafe path {rel}")
    return out


def download(job):
    url, dest, size, md5 = job
    if os.path.exists(dest) and (size is None or os.path.getsize(dest) == size):
        return "cached"
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    data = http_get(url, timeout=600)
    if md5 and hashlib.md5(data).hexdigest() != md5:
        raise RuntimeError(f"md5 mismatch for {url}")
    with open(dest + ".tmp", "wb") as f:
        f.write(data)
    os.replace(dest + ".tmp", dest)
    return "fetched"


def pick_res(node):
    for r in (RES, "2k"):
        if r in node:
            return r, node[r]
    raise KeyError(f"no {RES}/2k resolution")


def texture_jobs(aid):
    api_json("info", aid)
    files = api_json("files", aid)
    jobs = []
    for key, out in (("Diffuse", "diff"), ("nor_gl", "nor_gl"), ("arm", "arm")):
        if key not in files:
            raise KeyError(f"{aid}: map {key} missing")
        res, node = pick_res(files[key])
        fmt = "png" if "png" in node else "jpg"
        e = node[fmt]
        jobs.append((e["url"], os.path.join(SRC, aid, f"{out}.{fmt}"), e.get("size"), e.get("md5")))
    return jobs


def hdri_jobs(aid):
    api_json("info", aid)
    files = api_json("files", aid)
    res, node = pick_res(files["hdri"])
    e = node["hdr"]
    return [(e["url"], os.path.join(SRC, aid, f"{aid}_{res}.hdr"), e.get("size"), e.get("md5"))]


def sky_jobs(aid):
    api_json("info", aid)
    files = api_json("files", aid)
    res = CFG["skies"][aid].get("sourceRes", "4k")
    e = files["hdri"][res]["hdr"]
    return [(e["url"], os.path.join(SRC, aid, f"{aid}_{res}.hdr"), e.get("size"), e.get("md5"))]


def model_jobs(aid):
    api_json("info", aid)
    files = api_json("files", aid)
    res, node = pick_res(files["gltf"])
    e = node["gltf"]
    base = os.path.join(SRC, aid)
    jobs = [(e["url"], os.path.join(base, "model.gltf"), e.get("size"), e.get("md5"))]
    for rel, inc in e.get("include", {}).items():
        jobs.append((inc["url"], safe_join(base, rel), inc.get("size"), inc.get("md5")))
    # Alpha / mask maps are not referenced by the glTF export; grab them for alpha-tested foliage.
    for key, val in files.items():
        lk = key.lower()
        if not ("alpha" in lk or "mask" in lk or "opacity" in lk):
            continue
        if not isinstance(val, dict):
            continue
        try:
            _, n = pick_res(val)
        except KeyError:
            continue
        fmt = "png" if "png" in n else ("jpg" if "jpg" in n else None)
        if fmt:
            x = n[fmt]
            jobs.append((x["url"], os.path.join(base, "extra", f"{key}.{fmt}"), x.get("size"), x.get("md5")))
    return jobs


def main(argv):
    only = None
    ids = []
    it = iter(argv)
    for a in it:
        if a == "--only":
            only = next(it)
        else:
            ids.append(a)
    groups = (("textures", CFG["textures"], texture_jobs), ("hdris", CFG["hdris"], hdri_jobs),
              ("skies", list(CFG.get("skies", {}).keys()), sky_jobs),
              ("models", list(CFG["models"].keys()), model_jobs))
    failed = {}
    for name, lst, fn in groups:
        if only and only != name:
            continue
        for aid in lst:
            if ids and aid not in ids:
                continue
            try:
                jobs = fn(aid)
                with cf.ThreadPoolExecutor(4) as ex:
                    res = list(ex.map(download, jobs))
                total = sum(os.path.getsize(j[1]) for j in jobs)
                print(f"{name[:-1]:8s} {aid:32s} files={len(jobs):2d} fetched={res.count('fetched'):2d} {total/1e6:8.1f} MB", flush=True)
            except Exception as e:  # noqa: BLE001
                failed[aid] = str(e)
                print(f"FAILED   {aid}: {e}", flush=True)
    if failed:
        print("failures:", json.dumps(failed, indent=1))
    print("DONE")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

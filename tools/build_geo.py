"""Build web/static/basin.json from the QGIS map's GeoPackages (basin outline + named streams), simplified."""
import sqlite3, struct, json, sys, os
SRC = r"C:\Users\samue\Documents\Personal\Environmental\Etowah Map\data"
OUT = os.path.join(os.path.dirname(__file__), "..", "app", "static", "basin.json")
ENV_LEN = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}

def parse(gp):
    flags = gp[3]; le = flags & 1; off = 8 + ENV_LEN[(flags >> 1) & 7]
    return wkb(memoryview(gp), off)[0]

def wkb(b, o):
    le = b[o] == 1; e = "<" if le else ">"; o += 1
    t = struct.unpack_from(e + "I", b, o)[0]; o += 4
    base = t % 1000; dims = 2 + (1 if (t // 1000) in (1, 3) else 0) + (1 if (t // 1000) in (2, 3) else 0)
    if t & 0x80000000: dims += 1; base = t & 0xFFFF
    if t & 0x40000000: dims += 1
    def pts(o):
        n = struct.unpack_from(e + "I", b, o)[0]; o += 4
        out = []
        for i in range(n):
            x, y = struct.unpack_from(e + "dd", b, o); out.append((x, y)); o += 8 * dims
        return out, o
    if base == 2: return [pts(o)[0]], pts(o)[1]
    if base == 3:
        n = struct.unpack_from(e + "I", b, o)[0]; o += 4; rings = []
        for i in range(n): r, o = pts(o); rings.append(r)
        return rings, o
    if base in (5, 6):
        n = struct.unpack_from(e + "I", b, o)[0]; o += 4; parts = []
        for i in range(n): p, o = wkb(b, o); parts += p
        return parts, o
    raise ValueError(f"wkb type {t}")

def dp(pts, tol):
    if len(pts) < 3: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True; stack = [(0, len(pts) - 1)]
    while stack:
        a, z = stack.pop(); (x1, y1), (x2, y2) = pts[a], pts[z]; dx, dy = x2 - x1, y2 - y1; L = (dx * dx + dy * dy) or 1e-18
        best, bi = 0, -1
        for i in range(a + 1, z):
            px, py = pts[i]; t = max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / L))
            d = (px - x1 - t * dx) ** 2 + (py - y1 - t * dy) ** 2
            if d > best: best, bi = d, i
        if best > tol * tol: keep[bi] = True; stack += [(a, bi), (bi, z)]
    return [p for p, k in zip(pts, keep) if k]

r5 = lambda p: [round(p[0], 5), round(p[1], 5)]
b = sqlite3.connect("file:" + os.path.join(SRC, "etowah_basin.gpkg") + "?mode=ro", uri=True)
basin = [[r5(p) for p in dp(ring, 0.0012)] for ring in parse(b.execute("select geom from wbdhu8").fetchone()[0])]
s = sqlite3.connect("file:" + os.path.join(SRC, "etowah_streams.gpkg") + "?mode=ro", uri=True)
groups = {}
for name, g in s.execute("select GNIS_Name, geom from clipped where GNIS_Name is not null and GNIS_Name<>''"):
    groups.setdefault(name, []).extend(parse(g))
rivers = []
for name, lines in groups.items():
    total = sum(len(l) for l in lines)
    main = name == "Etowah River"
    if not main and total < 120: continue  # keep the bigger named streams only
    simp = [[r5(p) for p in dp(l, 0.0008 if main else 0.0015)] for l in lines]
    rivers.append({"name": name, "main": main, "lines": [l for l in simp if len(l) > 1]})
lk = sqlite3.connect("file:" + os.path.join(SRC, "raw", "NHDPLUS_H_0315_HU4_GDB", "etowah_lakes.gpkg") + "?mode=ro", uri=True)
lt = lk.execute("select table_name from gpkg_contents").fetchone()[0]
lcols = [c[1] for c in lk.execute(f'pragma table_info("{lt}")')]
area = next(c for c in lcols if c.lower() == "areasqkm"); gcol = next(c for c in lcols if c.lower() in ("geom", "geometry", "shape"))
lakes = []
for a, g in lk.execute(f'select "{area}", "{gcol}" from "{lt}" where "{area}" > 0.2'):
    rings = parse(g)
    lakes.append([[r5(p) for p in dp(r, 0.0006)] for r in rings[:1]])
print("lakes", len(lakes))
xs = [p[0] for r in basin for p in r]; ys = [p[1] for r in basin for p in r]
out = {"bbox": [min(xs), min(ys), max(xs), max(ys)], "basin": basin, "rivers": rivers, "lakes": lakes}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(out, open(OUT, "w"), separators=(",", ":"))
print("bbox", out["bbox"], "rivers", len(rivers), "bytes", os.path.getsize(OUT))

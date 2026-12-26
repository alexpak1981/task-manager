"""Models every asset in +1 City Smash with Blender and exports one GLB.

Run:  python build_assets.py [output_dir]      (needs `pip install bpy`)
or:   blender -b -P build_assets.py -- [output_dir]

Conventions
  * Blender axes: Z up, characters and vehicles face -Y (glTF: +Z).
  * Color attribute "Col": albedo with ray-cast ambient occlusion baked in.
  * UV.x: 0 = plain, 0..1 = window (value is its random seed), 2 = always lit.
  * UV.y: 1 = surface takes the per-instance tint.
  * "<name>__pN" objects are the pre-fractured pieces of "<name>".
"""
import base64
import math
import os
import random
import sys

import bpy  # must come first: it registers bmesh and mathutils
import bmesh
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
OUT = os.path.abspath(argv[0]) if argv else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets")
rnd = random.Random(7)
TAU = math.tau


def lin(h):
    h = h.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


WHITE, CREAM, GLASS, GLASS2 = "#ffffff", "#fff0d6", "#2f6f86", "#3d8fa3"
CONC, DARK, TRIM = "#cfc4b4", "#3b3f4a", "#f7ead2"


class M:
    """A small polygon builder: colored faces, optional bone tags."""

    def __init__(self):
        self.v, self.f, self.c, self.uv, self.b, self.mass = [], [], [], [], [], []
        self.bone = None
        self.xf = None

    def add(self, verts, faces, col, glow=0.0, tint=0.0):
        n = len(self.v)
        for p in verts:
            p = Vector(p)
            self.v.append(self.xf @ p if self.xf else p)
            self.b.append(self.bone)
        for f in faces:
            self.f.append([n + i for i in f])
            self.c.append(lin(col))
            self.uv.append((glow, tint))

    def box(self, x, y, z, sx, sy, sz, col=WHITE, glow=0, tint=0, taper=1.0, rot=None, mass=False, bottom=False):
        a, b = sx / 2, sy / 2
        vs = [(-a, -b, 0), (a, -b, 0), (a, b, 0), (-a, b, 0)]
        vs += [(p[0] * taper, p[1] * taper, sz) for p in vs]
        if rot:
            r = Euler(rot).to_matrix()
            vs = [r @ Vector(p) for p in vs]
        fs = [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        if bottom or rot or z > 0.05:
            fs.append((3, 2, 1, 0))
        self.add([(x + p[0], y + p[1], z + p[2]) for p in vs], fs, col, glow, tint)
        if mass:
            self.mass.append((x, y, z, sx * (1 + taper) / 2, sy * (1 + taper) / 2, sz))

    def cyl(self, x, y, z, r, h, n=10, col=WHITE, r2=None, axis="z", glow=0, tint=0, mass=False, phase=0.0):
        r2 = r if r2 is None else r2
        vs = []
        for rr, hh in ((r, 0), (r2, h)):
            for i in range(n):
                a = TAU * i / n + phase
                p = (rr * math.cos(a), rr * math.sin(a), hh)
                if axis == "x":
                    p = (p[2], p[0], p[1])
                elif axis == "y":
                    p = (p[1], p[2], p[0])
                vs.append((x + p[0], y + p[1], z + p[2]))
        fs = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        if r2 > 0.001:
            fs.append(tuple(range(n, 2 * n)))
        fs.append(tuple(reversed(range(n))))
        if h < 0:
            fs = [tuple(reversed(f)) for f in fs]
        self.add(vs, fs, col, glow, tint)
        if mass:
            self.mass.append((x, y, z, r * 1.5, r * 1.5, h))

    def sph(self, x, y, z, r, s=(1, 1, 1), seg=10, rings=6, col=WHITE, glow=0, tint=0, jitter=0.0):
        vs, fs = [(x, y, z - r * s[2])], []
        for i in range(1, rings):
            t = math.pi * i / rings
            for j in range(seg):
                a = TAU * j / seg
                k = 1 + rnd.uniform(-jitter, jitter)
                vs.append((x + r * s[0] * math.sin(t) * math.cos(a) * k, y + r * s[1] * math.sin(t) * math.sin(a) * k,
                           z - r * s[2] * math.cos(t) * k))
        vs.append((x, y, z + r * s[2]))
        top = len(vs) - 1
        for j in range(seg):
            k = (j + 1) % seg
            fs.append((0, 1 + k, 1 + j))
            for i in range(rings - 2):
                a = 1 + i * seg
                fs.append((a + j, a + k, a + seg + k, a + seg + j))
            a = 1 + (rings - 2) * seg
            fs.append((a + j, a + k, top))
        self.add(vs, fs, col, glow, tint)

    def cone(self, p, q, r, n=6, col=WHITE, glow=0, tint=0):
        p, q = Vector(p), Vector(q)
        m = (q - p).to_track_quat("Z", "Y").to_matrix()
        vs = [p + m @ Vector((r * math.cos(TAU * i / n), r * math.sin(TAU * i / n), 0)) for i in range(n)] + [q]
        self.add(vs, [(i, (i + 1) % n, n) for i in range(n)] + [tuple(reversed(range(n)))], col, glow, tint)

    def beam(self, p, q, w, col=WHITE, glow=0, tint=0):
        p, q = Vector(p), Vector(q)
        m = (q - p).to_track_quat("Z", "Y").to_matrix()
        d = (q - p).length
        o = w / 2
        vs = [p + m @ Vector(c) for c in ((-o, -o, 0), (o, -o, 0), (o, o, 0), (-o, o, 0),
                                          (-o, -o, d), (o, -o, d), (o, o, d), (-o, o, d))]
        self.add(vs, [(4, 5, 6, 7), (3, 2, 1, 0), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], col, glow, tint)

    def gable(self, x, y, z, sx, sy, h, col, over=0.4, wall=WHITE):
        a, b = sx / 2, sy / 2
        self.add([(x - a, y - b, z), (x + a, y - b, z), (x, y - b, z + h), (x - a, y + b, z), (x + a, y + b, z), (x, y + b, z + h)],
                 [(0, 1, 2), (4, 3, 5)], wall, 0, 1)
        t, o = 0.22, over
        s = h / a
        for d in (-1, 1):
            e, zb = x + d * (a + o), z - o * s
            vs = [(e, y - b - o, zb), (e, y + b + o, zb), (x, y + b + o, z + h), (x, y - b - o, z + h)]
            vs += [(p[0], p[1], p[2] + t) for p in vs]
            fs = [(4, 5, 6, 7), (3, 2, 1, 0), (0, 1, 5, 4), (1, 2, 6, 5), (3, 0, 4, 7)]
            self.add(vs, [f if d > 0 else tuple(reversed(f)) for f in fs], col)
        self.mass.append((x, y, z, sx * 0.55, sy, h * 0.6))

    def windows(self, x, y, z, sx, sy, sz, cols, rows, w=0.6, h=0.6, col=GLASS, sides="NSEW", colsy=None, frame=None, e=0.05):
        """Lay window quads on the walls of a box."""
        for s in sides:
            along = sx if s in "NS" else sy
            nc = cols if s in "NS" else (colsy or cols)
            cw, rh = along / nc, sz / rows
            for i in range(nc):
                for j in range(rows):
                    u = -along / 2 + cw * (i + 0.5)
                    v = z + rh * (j + 0.5)
                    for k, (ww, hh, cc) in enumerate([(w, h, frame)] * bool(frame) + [(w * (0.8 if frame else 1), h * (0.84 if frame else 1), col)]):
                        a, b, off = cw * ww / 2, rh * hh / 2, e * (k + 1)
                        q = [(u - a, v - b), (u + a, v - b), (u + a, v + b), (u - a, v + b)]
                        if s == "S":
                            vs = [(x + p, y - sy / 2 - off, t) for p, t in q]
                        elif s == "N":
                            vs = [(x - p, y + sy / 2 + off, t) for p, t in q]
                        elif s == "E":
                            vs = [(x + sx / 2 + off, y + p, t) for p, t in q]
                        else:
                            vs = [(x - sx / 2 - off, y - p, t) for p, t in q]
                        self.add(vs, [(0, 1, 2, 3)], cc, rnd.uniform(0.05, 0.95) if cc == col else 0)


# ---------------------------------------------------------------- mesh output

DIRS = []
for i in range(40):
    zz = 1 - (i + 0.5) / 40
    a = i * 2.399963
    rr = math.sqrt(1 - zz * zz)
    DIRS.append(Vector((rr * math.cos(a), rr * math.sin(a), zz)))


def bake_ao(me, dist, ground=True, strength=0.75):
    vs = [v.co.copy() for v in me.vertices]
    tree = BVHTree.FromPolygons(vs, [tuple(p.vertices) for p in me.polygons])
    col = me.color_attributes["Col"].data
    uv = me.uv_layers[0].data
    smooth = any(p.use_smooth for p in me.polygons)
    cache = {}
    for p in me.polygons:
        for li in p.loop_indices:
            if uv[li].uv[0] > 0:
                continue
            vi = me.loops[li].vertex_index
            key = vi if smooth and p.use_smooth else None
            if key is not None and key in cache:
                k = cache[key]
            else:
                n = me.vertices[vi].normal if key is not None else p.normal
                o = vs[vi].lerp(p.center, 0.0 if key is not None else 0.12) + n * dist * 0.012
                q = n.to_track_quat("Z", "Y")
                hit = 0
                for d in DIRS:
                    w = q @ d
                    r = tree.ray_cast(o, w, dist)
                    if r[0] is not None:
                        hit += 1 - r[3] / dist
                    elif ground and w.z < -0.02 and -o.z / w.z < dist:
                        hit += 1 - max(0, -o.z / w.z) / dist
                k = 1 - strength * min(1, 1.5 * hit / len(DIRS))
                if key is not None:
                    cache[key] = k
            c = col[li].color
            col[li].color = (c[0] * k, c[1] * k ** 1.12, c[2] * k ** 1.06, 1)


def link(name, me):
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if not me.materials:
        me.materials.append(MAT)
    return ob


def make(name, m, ao=2.5, smooth=False, ground=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in m.v], [], m.f)
    ca = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    uv = me.uv_layers.new(name="UV")
    for p in me.polygons:
        p.use_smooth = smooth
        for li in p.loop_indices:
            ca.data[li].color = (*m.c[p.index], 1)
            uv.data[li].uv = m.uv[p.index]
    me.update()
    if ao:
        bake_ao(me, ao, ground)
    me.color_attributes.active_color = me.color_attributes["Col"]
    return link(name, me)


def fracture(ob, m, n, inner="#b98a6a"):
    """Voronoi-cut the building skin, then give every piece a solid core."""
    xs, ys, zs = zip(*[tuple(v) for v in m.v])
    lo, hi = Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))
    size = hi - lo
    sites, tries = [], 0
    while len(sites) < n:
        best = None
        for _ in range(24):
            b = rnd.choice(m.mass)
            p = Vector((b[0] + rnd.uniform(-.5, .5) * b[3], b[1] + rnd.uniform(-.5, .5) * b[4], b[2] + rnd.random() * b[5]))
            d = min(((p - s) * 1.0).length for s in sites) if sites else 1
            if best is None or d > best[0]:
                best = (d, p)
        sites.append(best[1])
    k = 0
    for i, s in enumerate(sites):
        planes = [((s + t) / 2, (t - s).normalized()) for j, t in enumerate(sites) if j != i]
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        for co, no in planes:
            if not bm.faces:
                break
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
        cl, uvl = bm.loops.layers.float_color["Col"], bm.loops.layers.uv[0]
        c = lin(inner)
        for b in m.mass:
            core = bmesh.new()
            bmesh.ops.create_cube(core, size=1)
            for v in core.verts:
                v.co = Vector((b[0] + v.co.x * b[3] * .97, b[1] + v.co.y * b[4] * .97, b[2] + (v.co.z + .5) * b[5] * .985 + b[5] * .005))
            for co, no in planes:
                if not core.faces:
                    break
                r = bmesh.ops.bisect_plane(core, geom=core.verts[:] + core.edges[:] + core.faces[:], plane_co=co - no * 0.01 * size.length / 10, plane_no=no, clear_outer=True)
                ed = [e for e in r["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
                if ed:
                    bmesh.ops.holes_fill(core, edges=ed)
            if len(core.faces) > 3:
                vm = {v: bm.verts.new(v.co) for v in core.verts}
                for f in core.faces:
                    nf = bm.faces.new([vm[v] for v in f.verts])
                    g = rnd.uniform(.7, 1.1)
                    for lp in nf.loops:
                        lp[cl] = (c[0] * g, c[1] * g, c[2] * g, 1)
                        lp[uvl].uv = (0, 0)
            core.free()
        if len(bm.faces) < 4:
            bm.free()
            continue
        cen = sum((v.co for v in bm.verts), Vector()) / len(bm.verts)
        bmesh.ops.translate(bm, verts=bm.verts, vec=-cen)
        me = bpy.data.meshes.new(f"{ob.name}__p{k}")
        bm.to_mesh(me)
        bm.free()
        me.color_attributes.active_color = me.color_attributes["Col"]
        po = link(f"{ob.name}__p{k}", me)
        po.location = cen
        k += 1


# ---------------------------------------------------------------- buildings

def house_a():
    m = M()
    m.box(0, 0, 0, 8.6, 7.6, .4, CONC)
    m.box(0, .3, .4, 7.4, 6.2, 3, WHITE, tint=1, mass=True)
    m.gable(0, .3, 3.4, 7.4, 6.2, 2.7, "#b5452f")
    m.box(2.1, 1.4, 4.2, .9, .9, 2.4, "#a65a44")
    m.box(2.1, 1.4, 6.6, 1.15, 1.15, .25, CONC)
    m.box(0, -3.3, .4, 3, 1.2, .2, "#a9744b")
    m.box(0, -3.4, 2.9, 3.4, 1.6, .2, "#b5452f")
    for x in (-1.4, 1.4):
        m.box(x, -4, .4, .18, .18, 2.5, TRIM)
    m.box(0, -2.84, .4, 1.1, .1, 2.1, "#2e6e73")
    m.windows(-2.4, .3, 1.1, 2, 6.2, 1.8, 1, 1, .8, .8, sides="NS", frame=TRIM)
    m.windows(2.4, .3, 1.1, 2, 6.2, 1.8, 1, 1, .8, .8, sides="NS", frame=TRIM)
    m.windows(0, .3, 1.1, 7.4, 6.2, 1.8, 2, 1, .4, .8, sides="EW", frame=TRIM)
    m.windows(0, .3, 4, 1.6, 6.2, 1.2, 1, 1, .8, .9, sides="NS", frame=TRIM)
    return m, 7, "#c79a72"


def house_b():
    m = M()
    m.box(0, 0, 0, 9, 8, .4, CONC)
    m.box(-1.2, 0, .4, 5.6, 6.6, 5.6, WHITE, tint=1, mass=True)
    m.gable(-1.2, 0, 6, 5.6, 6.6, 2.4, "#41606e")
    m.box(2.9, .4, .4, 2.8, 5.4, 3, TRIM, mass=True)
    m.box(2.9, .4, 3.4, 3.2, 5.8, .3, "#41606e")
    m.box(2.9, -2.36, .4, 2.2, .1, 2.2, "#e9e1d2")
    for k in range(3):
        m.box(2.9, -2.42, .8 + k * .6, 2, .06, .08, "#a99e8c")
    m.windows(-1.2, 0, .9, 5.6, 6.6, 4.8, 2, 2, .5, .62, frame=TRIM)
    m.box(-1.2, -3.4, .4, 1.1, .16, 2.1, "#d9542f")
    m.box(-1.2, -3.8, 2.7, 1.9, 1.1, .16, "#41606e")
    return m, 8, "#c79a72"


def shop():
    m = M()
    m.box(0, 0, 0, 13, 11, .3, CONC)
    m.box(0, .5, .3, 12, 9.4, 5.2, WHITE, tint=1, mass=True)
    m.box(0, .5, 5.5, 12.5, 9.9, .5, TRIM)
    m.box(0, .5, 5.8, 11.4, 8.8, .25, "#8d8378")
    m.windows(0, .5, .7, 12, 9.4, 2.8, 4, 1, .86, .95, GLASS2, "S", frame=TRIM)
    m.windows(0, .5, 1, 12, 9.4, 3.4, 4, 1, .5, .6, sides="EWN")
    for i in range(8):
        x = -5.25 + i * 1.5
        c = "#e2492f" if i % 2 else "#fff4df"
        m.add([(x - .75, -4.2, 3.7), (x + .75, -4.2, 3.7), (x + .75, -5.9, 3), (x - .75, -5.9, 3), (x + .75, -5.9, 2.7), (x - .75, -5.9, 2.7)],
              [(3, 2, 1, 0), (5, 4, 2, 3), (0, 1, 4, 5)], c)
    m.box(0, -4.35, 4.1, 7, .3, 1.2, "#ffb52e", glow=2)
    for i in range(5):
        m.box(-2.4 + i * 1.2, -4.55, 4.4, .7, .1, .6, "#7a2417")
    m.box(-3, 2, 6, 2.2, 1.8, 1.2, "#b9b2a8")
    m.cyl(3, 2, 6, .7, 1, 8, "#9aa0a3")
    return m, 9, "#b86f50"


def brownstone():
    m = M()
    m.box(0, 0, 0, 12, 11, .4, CONC)
    m.box(0, .4, .4, 11, 9.4, 13.6, WHITE, tint=1, mass=True)
    for z in (4.2, 8.8, 13.4):
        m.box(0, .4, z, 11.4, 9.8, .35, TRIM)
    m.box(0, .4, 14, 11.8, 10.2, .7, "#6a3b32")
    m.windows(0, .4, 4.7, 11, 9.4, 8.8, 4, 3, .52, .66, frame=TRIM)
    m.windows(0, .4, .9, 11, 9.4, 3, 4, 1, .6, .8, sides="NEW", frame=TRIM)
    for x in (-3.4, 3.4):
        m.box(x, -4.8, .4, 2.6, 1.2, 12, WHITE, tint=1)
        m.windows(x, -4.8, .9, 2.6, 1.2, 11, 1, 4, .6, .6, sides="S", frame=TRIM)
        m.box(x, -4.8, 12.4, 2.9, 1.5, .4, TRIM)
    for i in range(4):
        m.box(0, -5.1 + i * .35, .4 + 0, 2, .5, .3 * (i + 1), CONC)
    m.box(0, -4.36, 1.4, 1.3, .12, 2.6, "#254f55")
    m.box(2, 2, 14.7, 2.4, 2.4, 2.2, "#a65a44")
    for x, y in ((-3, -1), (-1.6, -1), (-3, .4), (-1.6, .4)):
        m.box(x - .4, y + 1, 14.7, .16, .16, 1.4, DARK)
    m.cyl(-2.7, .7, 16, 1.3, 2, 10, "#93613f")
    m.cyl(-2.7, .7, 18, 1.45, 1, 10, "#5b4a43", r2=0)
    return m, 10, "#a85d45"


def apartment():
    m = M()
    m.box(0, 0, 0, 14.5, 14.5, .5, CONC)
    m.box(0, 0, .5, 12.5, 12.5, 21.5, WHITE, tint=1, mass=True)
    m.box(0, 0, 22, 13.1, 13.1, .8, TRIM)
    for f in range(7):
        z = 1 + f * 3
        for s in (-1, 1):
            for x in (-3.4, 3.4):
                if f:
                    m.box(x, s * 6.9, z, 3.8, 1.4, .25, TRIM)
                    m.box(x, s * 7.55, z + .25, 3.8, .12, .8, "#e07b4c" if (f + (x > 0)) % 2 else "#4fa3a5")
        m.windows(0, 0, z, 12.5, 12.5, 3, 4, 1, .62, .68, frame=TRIM)
    m.box(3, 3, 22.8, 3.4, 3.4, 2.6, "#c1b3a0")
    m.cyl(-3, -2, 22.8, 1.5, 2.6, 10, "#5fa7a8")
    m.beam((-1, 4, 22.8), (-1, 4, 28), .2, DARK)
    return m, 12, "#bb8a70"


def office():
    m = M()
    m.box(0, 0, 0, 15, 15, .6, CONC)
    m.box(0, 0, .6, 12, 12, 4, "#50606b", mass=True)
    m.windows(0, 0, .8, 12, 12, 3.4, 4, 1, .86, .9, GLASS2)
    m.box(0, 0, 4.6, 13.6, 13.6, 31, WHITE, tint=1, mass=True)
    m.windows(0, 0, 5.4, 13.6, 13.6, 29.6, 3, 9, .94, .56)
    for s in (-1, 1):
        for x in (-4.5, 0, 4.5):
            m.box(x, s * 7, 4.6, .5, .5, 31.6, TRIM)
            m.box(s * 7, x, 4.6, .5, .5, 31.6, TRIM)
    m.box(0, 0, 35.6, 14.4, 14.4, 1, TRIM)
    m.box(-2, 2, 36.6, 6, 5, 2.4, "#a59c92")
    m.cyl(3.6, -3.6, 36.6, 2.1, .3, 14, "#e2492f")
    m.box(0, -7.1, 30.6, 8, .5, 3, "#e2492f", glow=2)
    for i in range(3):
        m.box(-2.2 + 2.2 * i, -7.4, 31.3, 1.3, .15, 1.6, "#fff4df", glow=2)
    return m, 14, "#a7a19a"


def tower_deco():
    m = M()
    m.box(0, 0, 0, 27, 27, .8, CONC)
    tiers = [(24, .8, 20), (19, 20.8, 26), (14, 46.8, 22), (9, 68.8, 12)]
    for w, z, h in tiers:
        m.box(0, 0, z, w, w, h, WHITE, tint=1, mass=True)
        n = max(3, round(w / 4))
        m.windows(0, 0, z + .6, w, w, h - 1.6, n, max(2, round(h / 4)), .4, .74)
        for i in range(n + 1):
            u = -w / 2 + i * w / n
            for s in (-1, 1):
                m.box(u, s * (w / 2 + .25), z, .7, .7, h + .8, TRIM)
                if 0 < i < n:
                    m.box(s * (w / 2 + .25), u, z, .7, .7, h + .8, TRIM)
        m.box(0, 0, z + h - .6, w + .5, w + .5, .8, "#d99a3d")
    m.box(0, -12.2, .8, 8, 1.4, 6, "#d99a3d")
    m.box(0, -12.9, .8, 5, .4, 4.6, GLASS2, glow=.3)
    m.cyl(0, 0, 81, 4.6, 7, 8, "#3f9a93", r2=2.2, phase=TAU / 16)
    m.cyl(0, 0, 88, 2.2, 6, 8, "#d99a3d", r2=.7)
    m.cyl(0, 0, 94, .5, 13, 6, "#d99a3d", r2=.08)
    return m, 18, "#c2a489"


def tower_glass():
    m = M()
    m.box(0, 0, 0, 25, 25, .8, CONC)
    m.box(0, 0, .8, 20, 20, 6, "#efe6d6", mass=True)
    m.windows(0, 0, 1.2, 20, 20, 5, 5, 1, .88, .9, GLASS2)
    n, segs, h = 8, 11, 66
    prev = None
    for k in range(segs + 1):
        t = k / segs
        r = 10.4 * (1 - .28 * t + .12 * math.sin(t * math.pi))
        ring = [(r * math.cos(TAU * i / n + t * .95 + TAU / 16), r * math.sin(TAU * i / n + t * .95 + TAU / 16), 6.8 + h * t) for i in range(n)]
        if prev:
            for i in range(n):
                j = (i + 1) % n
                a, b, c, d = (Vector(prev[i]), Vector(prev[j]), Vector(ring[j]), Vector(ring[i]))
                m.add([a, b, c, d], [(0, 1, 2, 3)], WHITE, 0, 1)
                o = ((a + c) / 2 * 1).normalized()
                o.z = 0
                o = o.normalized() * .1
                cc = (a + b + c + d) / 4
                m.add([cc + (p - cc) * Vector((.92, .92, .78)) + o if False else Vector(((p.x - cc.x) * .92 + cc.x + o.x, (p.y - cc.y) * .92 + cc.y + o.y, (p.z - cc.z) * .74 + cc.z)) for p in (a, b, c, d)],
                      [(0, 1, 2, 3)], GLASS if (i + k) % 3 else GLASS2, rnd.uniform(.05, .95))
        prev = ring
    m.add(prev, [tuple(range(n))], TRIM)
    m.cyl(0, 0, 72.8, 5, 2, 8, "#a59c92")
    m.cyl(0, 0, 74.8, 3.8, .4, 12, "#ffb52e", glow=2)
    for z0, z1, s in ((6.8, 28, 13), (28, 50, 13), (50, 72, 11)):
        m.mass.append((0, 0, z0, s, s, z1 - z0))
    return m, 17, "#9fb0b3"


def tower_round():
    m = M()
    m.box(0, 0, 0, 25, 25, .8, CONC)
    z = .8
    for r, fl in ((11, 5), (9.2, 6), (7.2, 4)):
        for f in range(fl):
            m.cyl(0, 0, z, r, 1.2, 16, WHITE, tint=1)
            n = 16
            for i in range(n):
                a, b = TAU * i / n, TAU * (i + 1) / n
                q = r * .95
                m.add([(q * math.cos(a), q * math.sin(a), z + 1.2), (q * math.cos(b), q * math.sin(b), z + 1.2),
                       (q * math.cos(b), q * math.sin(b), z + 3.7), (q * math.cos(a), q * math.sin(a), z + 3.7)], [(0, 1, 2, 3)],
                      GLASS if i % 2 else GLASS2, rnd.uniform(.05, .95))
            z += 3.7
        m.mass.append((0, 0, z - fl * 3.7, r * 1.4, r * 1.4, fl * 3.7))
        m.cyl(0, 0, z, r + .3, .9, 16, "#e07b4c")
        z += .9
    m.cyl(0, 0, z, 5, 4, 16, "#4fa3a5", r2=2.6)
    m.sph(0, 0, z + 5.4, 2.6, seg=12, rings=8, col="#ffd27a", glow=2)
    m.cyl(0, 0, z + 7.6, .3, 7, 6, TRIM, r2=.05)
    return m, 16, "#c9b8a5"


def tower_needle():
    m = M()
    m.box(0, 0, 0, 27, 27, 1, CONC)
    tiers = [(21, 1, 34, .93), (17, 35, 38, .92), (12.5, 73, 32, .88)]
    for w, z, h, t in tiers:
        m.box(0, 0, z, w, w, h, WHITE, tint=1, taper=t, mass=True)
        q = w * (1 + t) / 2
        for s in "NSEW":
            pass
        a0, a1 = w / 2, w * t / 2
        rows = round(h / 4.2)
        for side in range(4):
            R = Matrix.Rotation(side * TAU / 4, 3, "Z")
            for i in range(3):
                for j in range(rows):
                    u0, u1 = -1 + (i + .08) * 2 / 3, -1 + (i + .92) * 2 / 3
                    k0, k1 = (j + .2) / rows, (j + .82) / rows
                    r0, r1 = a0 + (a1 - a0) * k0, a0 + (a1 - a0) * k1
                    m.add([R @ Vector(p) for p in ((u0 * r0, -r0 - .1, z + h * k0), (u1 * r0, -r0 - .1, z + h * k0),
                                                   (u1 * r1, -r1 - .1, z + h * k1), (u0 * r1, -r1 - .1, z + h * k1))],
                          [(0, 1, 2, 3)], GLASS2 if j % 4 == 0 else GLASS, rnd.uniform(.05, .95))
        m.box(0, 0, z + h - .5, q + .6, q + .6, 1.4, "#e2492f")
    m.box(0, 0, 105.9, 8, 8, 5, TRIM, taper=.5)
    m.cyl(0, 0, 110, 1, 16, 6, "#e2492f", r2=.5)
    m.cyl(0, 0, 126, .4, 10, 6, TRIM, r2=.05)
    m.sph(0, 0, 126, 1.1, seg=8, rings=6, col="#ff5a3c", glow=2)
    return m, 20, "#b6a596"


def clock_tower():
    m = M()
    m.box(0, 0, 0, 12, 12, .8, CONC)
    m.box(0, 0, .8, 8, 8, 25, WHITE, tint=1, mass=True)
    for z in (.8, 9, 18):
        m.box(0, 0, z, 8.7, 8.7, .9, TRIM)
    m.windows(0, 0, 2.4, 8, 8, 15, 2, 3, .4, .6, frame=TRIM)
    m.box(0, 0, 25.8, 9.6, 9.6, 8.4, TRIM, mass=True)
    for s in range(4):
        m.xf = Matrix.Rotation(s * TAU / 4, 4, "Z")
        m.cyl(0, -4.8, 30, 3.3, -.3, 18, "#d99a3d", axis="y")
        m.cyl(0, -4.9, 30, 2.8, -.35, 18, "#fff6dc", axis="y", glow=2)
        m.box(0, -5.35, 30, .35, .12, 2.2, DARK)
        m.box(.8, -5.35, 29.85, 1.6, .12, .35, DARK)
    m.xf = None
    m.box(0, 0, 34.2, 10.6, 10.6, .8, "#d99a3d")
    m.box(0, 0, 35, 9.4, 9.4, 9, "#2f7f7c", taper=.04)
    m.cyl(0, 0, 43, .25, 4, 6, "#d99a3d", r2=.03)
    return m, 12, "#b98a6a"


def water_tower():
    m = M()
    for a in range(4):
        x, y = 3.2 * math.cos(TAU * a / 4 + .785), 3.2 * math.sin(TAU * a / 4 + .785)
        m.beam((x * 1.25, y * 1.25, 0), (x * .9, y * .9, 11), .5, "#c5cdd0")
        x2, y2 = 3.2 * math.cos(TAU * (a + 1) / 4 + .785), 3.2 * math.sin(TAU * (a + 1) / 4 + .785)
        m.beam((x * 1.2, y * 1.2, 1), (x2, y2, 8), .18, "#c5cdd0")
        m.beam((x2 * 1.2, y2 * 1.2, 1), (x, y, 8), .18, "#c5cdd0")
    m.cyl(0, 0, 0, .7, 11, 8, "#c5cdd0")
    m.cyl(0, 0, 10, 2, 1.6, 14, "#e2492f", r2=4.6)
    m.cyl(0, 0, 11.6, 4.6, 4.4, 14, "#fff4df", mass=True)
    m.cyl(0, 0, 13, 4.68, 1.3, 14, "#e2492f")
    m.cyl(0, 0, 16, 4.8, 2.6, 14, "#e2492f", r2=.3)
    m.mass.append((0, 0, 0, 4, 4, 10))
    return m, 8, "#c5cdd0"


def fuel_tank():
    m = M()
    m.box(0, 0, 0, 11, 11, .3, "#9d958a")
    m.cyl(0, 0, .3, 4.4, 6.5, 16, "#fff4df", mass=True)
    m.cyl(0, 0, 2.6, 4.48, 1.5, 16, "#ff8a1f")
    m.cyl(0, 0, 6.8, 4.6, 1.4, 16, "#e2492f", r2=.6)
    m.beam((4.9, 0, .3), (4.9, 0, 7), .25, DARK)
    m.cyl(-4, -4, .3, .5, 2, 8, "#ffcf3f")
    m.box(0, -4.6, 4.5, 2.4, .2, 1.8, "#e2492f", glow=2)
    return m, 8, "#5a504c"


def ferris():
    m = M()
    R, z = 17, 20
    m.box(0, 0, 0, 24, 12, .8, "#e07b4c")
    for y in (-3.4, 3.4):
        for x in (-9, 9):
            m.beam((x, y * 1.3, .8), (0, y * .7, z), .8, "#fff4df")
    m.cyl(0, -3, z, 1.5, 6, 10, "#ffb52e", axis="y")
    n = 14
    for y in (-1.6, 1.6):
        for i in range(n):
            a, b = TAU * i / n, TAU * (i + 1) / n
            p, q = (R * math.cos(a), y, z + R * math.sin(a)), (R * math.cos(b), y, z + R * math.sin(b))
            m.beam(p, q, .5, "#ff8f6b", glow=2)
            m.beam((0, y, z), p, .22, "#fff4df")
    for i in range(n):
        a = TAU * i / n
        x, zz = R * math.cos(a), z + R * math.sin(a)
        m.box(x, 0, zz - 2.4, 2.2, 2, 2, ["#e2492f", "#4fa3a5", "#ffb52e"][i % 3])
        m.box(x, 0, zz - .4, 2.6, 2.4, .3, TRIM)
    m.mass += [(0, 0, 0, 14, 8, 6), (0, 0, 14, 24, 4, 12), (0, 0, 4, 12, 4, 30)]
    return m, 14, "#fff4df"


def crane():
    m = M()
    m.box(0, 0, 0, 16, 16, .5, "#b59b78")
    for f in range(4):
        m.box(1.5, 1.5, .5 + f * 4.2, 11, 11, .6, CONC)
        for x in (-3, 6):
            for y in (-3, 6):
                m.box(x, y, 1.1 + f * 4.2, .8, .8, 3.6, "#b3a898")
    Y = "#ffb52e"
    for z in range(0, 36, 4):
        for (a, b) in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            m.beam((-6 + a, -6 + b, z), (-6 + a, -6 + b, z + 4), .28, Y)
        m.beam((-7, -7, z), (-5, -7, z + 4), .2, Y)
        m.beam((-7, -5, z), (-7, -7, z + 4), .2, Y)
    m.box(-6, -6, 36, 2.8, 2.8, 2.6, "#e2492f")
    m.beam((-14, -6, 38.5), (18, -6, 38.5), .8, Y)
    m.beam((-6, -6, 38), (-6, -6, 44), .5, Y)
    m.beam((-6, -6, 44), (14, -6, 39), .16, DARK)
    m.beam((-6, -6, 44), (-13, -6, 39), .16, DARK)
    m.box(-13, -6, 36, 3, 2, 2.4, CONC)
    m.beam((11, -6, 38), (11, -6, 24), .12, DARK)
    m.box(11, -6, 22, 3, 1, 2, "#b5452f")
    m.mass += [(1.5, 1.5, .5, 11, 11, 16), (-6, -6, 0, 2.4, 2.4, 40)]
    return m, 12, CONC


BUILDINGS = dict(houseA=house_a, houseB=house_b, shop=shop, brownstone=brownstone, apartment=apartment, office=office,
                 deco=tower_deco, glass=tower_glass, round=tower_round, needle=tower_needle, clock=clock_tower,
                 water=water_tower, fuel=fuel_tank, ferris=ferris, crane=crane)


# ---------------------------------------------------------------- props

def props():
    m = M()
    m.cyl(0, 0, 0, .28, 2, 6, "#8a5a3c", r2=.2)
    m.sph(0, 0, 3.3, 1.75, (1, 1, .9), 9, 6, "#5fae5a", tint=1, jitter=.1)
    m.sph(.9, .4, 2.6, 1.1, (1, 1, .9), 8, 5, "#4c9a50", tint=1, jitter=.1)
    m.sph(-.8, -.4, 2.8, 1.1, (1, 1, .9), 8, 5, "#74bd62", tint=1, jitter=.1)
    make("tree", m, 1.6)

    m = M()
    m.cyl(0, 0, 0, .25, 1.2, 6, "#7a4e36")
    for i, (r, z, h) in enumerate(((1.7, 1, 2.2), (1.35, 2.3, 2), (.95, 3.6, 2))):
        m.cyl(0, 0, z, r, h, 8, ["#2f7d5b", "#3a8f66", "#4aa274"][i], r2=.05, tint=1, phase=i * .3)
    make("pine", m, 1.6)

    m = M()
    pts = [(0, 0, 0), (.15, 0, 1.6), (.4, 0, 3.2), (.8, 0, 4.8), (1.3, 0, 6.2)]
    for p, q in zip(pts, pts[1:]):
        m.beam(p, (q[0], q[1], q[2] + .05), .34, "#a87850")
    for i in range(7):
        a = TAU * i / 7
        c, s = math.cos(a), math.sin(a)
        t = Vector(pts[-1])
        n = Vector((-s, c, 0)) * .45
        p1, p2 = t + Vector((c * 1.4, s * 1.4, .55)), t + Vector((c * 2.8, s * 2.8, -.7))
        d = Vector((0, 0, .12))
        m.add([t + d, p1 - n, p1 + n, p2, t - d], [(0, 1, 2), (1, 3, 2), (4, 2, 1)], "#4aa05a" if i % 2 else "#62b562", tint=1)
    m.sph(1.3, .2, 6, .28, seg=6, rings=4, col="#7a4a2c")
    make("palm", m, 1.6)

    def wheels(m, xs, ys, r=.38, w=.3):
        for x in xs:
            for y in ys:
                m.cyl(x - w / 2, y, r, r, w, 8, "#2a2a30", axis="x")
                m.cyl(x - w / 2 - .02, y, r, r * .5, w + .04, 6, "#d8d8d8", axis="x")

    m = M()
    m.box(0, 0, .35, 1.9, 4.3, .65, WHITE, tint=1, taper=.95, bottom=True)
    m.box(0, .25, 1, 1.68, 2.3, .62, GLASS, taper=.8)
    m.box(0, .25, 1.6, 1.36, 1.84, .07, WHITE, tint=1)
    m.box(0, -2.1, .55, 1.3, .12, .25, DARK)
    for x in (-.68, .68):
        m.box(x, -2.14, .62, .34, .1, .2, "#fff3c4", glow=2)
        m.box(x, 2.12, .62, .34, .1, .2, "#ff3b2f", glow=2)
    wheels(m, (-.86, .86), (-1.35, 1.35))
    make("car", m, .9)

    m = M()
    m.box(0, 0, .5, 2.5, 9, 2.6, WHITE, tint=1, bottom=True)
    m.box(0, 0, 3.1, 2.3, 8.6, .2, TRIM)
    m.windows(0, 0, 1.7, 2.5, 9, 1.1, 1, 1, .85, .9, sides="NS")
    m.windows(0, 0, 1.7, 2.5, 9, 1.1, 1, 1, .85, .9, sides="EW", colsy=6)
    m.box(0, -4.55, .8, 2, .1, .3, "#fff3c4", glow=2)
    wheels(m, (-1.15, 1.15), (-3, 3), .5)
    make("bus", m, 1.2)

    m = M()
    m.box(0, 1.2, .8, 2.4, 5.4, 2.7, WHITE, tint=1, bottom=True)
    m.box(0, -2.7, .6, 2.3, 1.9, 2, "#e2492f", taper=.92, bottom=True)
    m.windows(0, -2.7, 1.5, 2.2, 1.9, 1, 1, 1, .85, .9, sides="SEW")
    m.box(0, 0, .5, 1.6, 7, .35, DARK)
    wheels(m, (-1.05, 1.05), (-2.6, 1.4, 3), .5)
    make("truck", m, 1.2)

    m = M()
    m.cyl(0, 0, 0, .22, .4, 6, DARK)
    m.cyl(0, 0, .4, .09, 5, 6, DARK)
    m.beam((0, 0, 5.3), (0, -1.5, 5.6), .1, DARK)
    m.box(0, -1.5, 5.4, .35, .8, .2, "#ffe2a0", glow=2)
    make("lamp", m, .8)

    m = M()
    m.cyl(0, 0, 0, .28, .8, 8, "#e2492f")
    m.sph(0, 0, .85, .28, seg=8, rings=5, col="#e2492f")
    m.cyl(-.42, 0, .55, .13, .84, 6, "#ffcf3f", axis="x")
    make("hydrant", m, .5)

    m = M()
    for x in (-2.4, 2.4):
        m.box(x, 0, 0, .3, .3, 4, DARK)
    m.box(0, 0, 3.6, 8, .5, 4, TRIM, bottom=True)
    m.box(0, -.3, 3.9, 7.4, .1, 3.4, "#38a3a5", glow=2)
    m.cyl(-2, -.32, 5.6, 1.1, -.1, 14, "#ffd166", axis="y", glow=2)
    m.box(1.5, -.4, 5.9, 3, .1, .7, "#fff4df", glow=2)
    m.box(1.5, -.4, 4.8, 3, .1, .5, "#e2492f", glow=2)
    make("billboard", m, 1.2)

    m = M()
    m.add([(-1.5, 3.5, 0), (1.5, 3.5, 0), (1.5, -1.5, 0), (0, -4.6, .5), (-1.5, -1.5, 0), (-1.9, 3.7, 1.4), (1.9, 3.7, 1.4), (1.9, -1.6, 1.4), (0, -5.4, 1.9), (-1.9, -1.6, 1.4)],
          [(5, 9, 8, 7, 6), (0, 1, 6, 5), (1, 2, 7, 6), (2, 3, 8, 7), (3, 4, 9, 8), (4, 0, 5, 9)], WHITE, tint=1)
    m.box(0, 1, 1.4, 2.2, 3, 1.5, TRIM)
    m.windows(0, 1, 1.8, 2.2, 3, .9, 2, 1, .8, .8)
    m.beam((0, .6, 2.9), (0, .6, 7.6), .14, DARK)
    m.add([(0, .4, 7.4), (0, .4, 3.2), (0, -3.8, 3.2)], [(0, 1, 2)], "#fff4df")
    make("boat", m, 1.2)

    m = M()
    m.box(0, 0, .5, 3.4, 5.6, .9, "#6f8a5a", tint=1, bottom=True, taper=.92)
    for x in (-1.6, 1.6):
        m.box(x, 0, .05, .8, 6, 1, "#40443f", bottom=True)
        for y in (-2.2, -.75, .75, 2.2):
            m.cyl(x - .45, y, .5, .42, .9, 8, "#777a70", axis="x")
    m.cyl(0, .3, 1.4, 1.3, .9, 8, "#7f9c68", r2=1, tint=1)
    m.cyl(0, -.7, 1.9, .2, -3.4, 8, "#566b47", axis="y")
    m.cyl(0, -4, 1.9, .3, -.5, 8, DARK, axis="y")
    m.cyl(-.3, .5, 2.3, .35, .2, 8, DARK)
    make("tank", m, 1.2)

    m = M()
    m.sph(0, -.6, 0, 1.4, (.95, 1.5, 1), 10, 7, "#5c7486", tint=1)
    m.sph(0, -1.7, .15, 1.1, (.95, 1.1, .85), 10, 6, GLASS2, glow=.4)
    m.beam((0, 1, .2), (0, 5.4, .6), .42, "#5c7486", tint=1)
    m.box(0, 5.3, .4, .14, 1, 1.7, "#e2492f")
    m.box(0, 5, .5, 2, .6, .12, "#e2492f")
    m.cyl(0, -.3, 1.3, .16, .7, 6, DARK)
    for x in (-1, 1):
        m.beam((x, -2, -1.7), (x, 1.2, -1.7), .14, DARK)
        m.beam((x * .8, -.9, -1), (x, -.9, -1.7), .12, DARK)
        m.cyl(x * 1.6, -1, -.4, .3, 1.6, 8, "#e9c15a", axis="y")
    make("heli", m, 1.2, ground=False)
    m = M()
    m.box(0, 0, 0, .34, 9, .08, DARK, bottom=True)
    m.box(0, 0, 0, 9, .34, .08, DARK, bottom=True)
    make("rotor", m, 0)

    m = M()
    m.cyl(0, 0, -.6, .24, 1.4, 8, "#fff4df")
    m.cone((0, 0, .8), (0, 0, 1.5), .24, 8, "#e2492f")
    for a in range(4):
        m.xf = Matrix.Rotation(a * TAU / 4, 4, "Z")
        m.box(.35, 0, -.6, .35, .06, .5, "#e2492f", bottom=True)
    m.xf = None
    make("missile", m, 0)

    # Rubble pile, 10 m wide
    m = M()
    for i in range(34):
        a, r = rnd.random() * TAU, rnd.random() ** .6 * 4.6
        s = rnd.uniform(.7, 2.1) * (1.15 - r / 7)
        m.box(r * math.cos(a), r * math.sin(a), -.2 + rnd.random() * (1.3 - r * .25), s, s * rnd.uniform(.5, 1), s * rnd.uniform(.3, .8),
              rnd.choice(["#a89a8b", "#8c7f74", "#b9775a", "#c9bdab", "#6e6660"]), rot=(rnd.uniform(-.6, .6), rnd.uniform(-.6, .6), rnd.random() * 3), tint=1)
    for i in range(7):
        a = rnd.random() * TAU
        p = (2.4 * math.cos(a), 2.4 * math.sin(a), .2)
        m.beam(p, (p[0] * 1.3, p[1] * 1.3, rnd.uniform(1.6, 2.8)), .12, "#6b4a3c")
    make("rubble", m, 1.6)

    for k in range(3):
        m = M()
        for i in range(7):
            x = (i - 3) * 2.6
            r = 3.4 - abs(i - 3) * .55 + rnd.uniform(-.4, .4)
            m.sph(x, rnd.uniform(-1.3, 1.3), r * .55, r, (1, .9, .75), 12, 8, "#ffffff")
        make(f"cloud{k}", m, 4, smooth=True, ground=False)

    m = M()
    m.cyl(0, -.12, 0, .8, .24, 18, "#ffc31f", axis="y")
    m.cyl(0, -.17, 0, .58, .34, 18, "#ffe27a", axis="y")
    m.box(0, 0, -.36, .2, .42, .72, "#d98a00", bottom=True)
    m.box(0, 0, -.1, .62, .42, .2, "#d98a00", bottom=True)
    make("coin", m, 0)

    m = M()
    n, rings = 22, 7
    grid = []
    for j in range(rings):
        t = j / (rings - 1)
        for i in range(n):
            a = TAU * i / n
            r = 60 * (1 - t) ** .8 * (1 + .22 * math.sin(a * 3 + j) + rnd.uniform(-.1, .1))
            grid.append((r * math.cos(a) * 1.5, r * math.sin(a), 62 * t ** 1.25 * (1 + rnd.uniform(-.08, .08))))
    for j in range(rings - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            for tri in ((a, b, b + n), (a, b + n, a + n)):
                snow = j > 3 or (j == 3 and rnd.random() > .5)
                m.add([grid[t] for t in tri], [(0, 1, 2)], "#ffffff" if snow else ["#6f8f86", "#7f9c8c", "#8f9a86"][j % 3], tint=0 if snow else 1)
    make("mountain", m, 0)

    m = M()
    prof = [(0, 0), (1, .1), (.55, .5), (1.2, .8), (.35, 1)]
    m.sph(0, 0, 0, .7, seg=7, rings=5, col="#c9bdab", tint=1, jitter=.25)
    make("chunk", m, 0)


# ---------------------------------------------------------------- characters

BONES = {
    "root": ((0, .2, 3.0), None), "spine": ((0, .1, 3.8), "root"), "chest": ((0, -.1, 5.5), "spine"),
    "head": ((0, -.5, 7.5), "chest"), "jaw": ((0, -.95, 7.75), "head"),
}
for s, n in ((1, "L"), (-1, "R")):
    BONES[f"armU_{n}"] = ((1.75 * s, -.2, 6.4), "chest")
    BONES[f"armL_{n}"] = ((2.75 * s, -.6, 5.2), f"armU_{n}")
    BONES[f"legU_{n}"] = ((1.35 * s, .15, 3.1), "root")
    BONES[f"legL_{n}"] = ((1.65 * s, .1, 1.8), f"legU_{n}")
    BONES[f"foot_{n}"] = ((1.7 * s, .1, .7), f"legL_{n}")
TAIL = [((0, 1.5, 2.7), 1.45), ((0, 3.2, 2.0), 1.12), ((0, 4.9, 1.4), .84), ((0, 6.5, 1.1), .58), ((0, 7.9, 1.2), .36), ((0, 9.2, 1.6), .1)]
for i in range(5):
    BONES[f"tail{i + 1}"] = (TAIL[i][0], f"tail{i}" if i else "root")


def armature(name, tail=True):
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    for b, (p, par) in BONES.items():
        if not tail and b.startswith("tail"):
            continue
        e = arm.edit_bones.new(b)
        e.head = p
        e.tail = Vector(p) + Vector((0, 0, .6))
        if par:
            e.parent = arm.edit_bones[par]
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


SEGS = {"root": ((0, .1, 2.6), (0, 0, 3.8), 1.9), "spine": ((0, -.1, 3.9), (0, -.1, 5.2), 2.0), "chest": ((0, -.1, 5.5), (0, -.3, 7.0), 1.6),
        "head": ((0, -.8, 8.2), (0, -2.4, 8.3), 1.3)}
for s, n in ((1, "L"), (-1, "R")):
    SEGS[f"armU_{n}"] = ((1.95 * s, -.2, 6.2), (2.6 * s, -.5, 5.4), .72)
    SEGS[f"armL_{n}"] = ((2.75 * s, -.7, 5.1), (2.8 * s, -1.9, 4.7), .62)
    SEGS[f"legU_{n}"] = ((1.45 * s, .1, 2.8), (1.6 * s, .1, 2.0), 1.15)
    SEGS[f"legL_{n}"] = ((1.65 * s, .1, 1.6), (1.7 * s, 0, .9), .85)
    SEGS[f"foot_{n}"] = ((1.7 * s, .1, .45), (1.75 * s, -1.4, .4), .8)
for i in range(5):
    SEGS[f"tail{i + 1}"] = (tuple(Vector(TAIL[i][0]).lerp(Vector(TAIL[i + 1][0]), .15)), TAIL[i + 1][0], TAIL[i][1] * .9)


def seg_weights(co):
    """Smooth capsule-distance weights, limited to four bones."""
    w = []
    for b, (p, q, r) in SEGS.items():
        if co.x * (1 if b.endswith("_L") else -1 if b.endswith("_R") else 0) < -.05:
            continue
        p, q = Vector(p), Vector(q)
        d = q - p
        t = max(0, min(1, (co - p).dot(d) / d.length_squared))
        x = max(.02, (co - p - d * t).length / r)
        w.append((x ** -7, b))
    w.sort(reverse=True)
    w = w[:4]
    tot = sum(x for x, _ in w)
    return [(b, x / tot) for x, b in w]


def remesh(parts, voxel, smooth_it, tris, name):
    m = M()
    for x, y, z, r, s in parts:
        m.sph(x, y, z, r, s, 20, 14)
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in m.v], [], m.f)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    a = ob.modifiers.new("r", "REMESH")
    a.mode, a.voxel_size = "VOXEL", voxel
    b = ob.modifiers.new("s", "SMOOTH")
    b.factor, b.iterations = .5, smooth_it
    dg = bpy.context.evaluated_depsgraph_get()
    cnt = sum(len(p.vertices) - 2 for p in ob.evaluated_get(dg).data.polygons)
    d = ob.modifiers.new("d", "DECIMATE")
    d.ratio = min(1, tris / cnt)
    dg = bpy.context.evaluated_depsgraph_get()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    return [v.co.copy() for v in out.vertices], [tuple(p.vertices) for p in out.polygons]


def chain(pts, step=.22):
    out = []
    for (p, r, s), (q, r2, s2) in zip(pts, pts[1:]):
        p, q = Vector(p), Vector(q)
        n = max(2, int((q - p).length / step))
        for i in range(n + 1):
            t = i / n
            c = p.lerp(q, t)
            out.append((c.x, c.y, c.z, r + (r2 - r) * t, tuple(s[k] + (s2[k] - s[k]) * t for k in range(3))))
    return out


O = (1, 1, 1)


def finish_character(name, verts, faces, cols, uvs, weights, smooth, tail=True, ao=2.2):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    ca = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    uv = me.uv_layers.new(name="UV")
    for p in me.polygons:
        p.use_smooth = smooth[p.index]
        for li, vi in zip(p.loop_indices, p.vertices):
            c = cols[p.index]
            ca.data[li].color = (*(c(verts[vi]) if callable(c) else c), 1)
            uv.data[li].uv = uvs[p.index]
    me.update()
    bake_ao(me, ao, False, .7)
    me.color_attributes.active_color = ca
    ob = link(name, me)
    arm = armature(name + "Rig", tail)
    for b in arm.data.bones:
        ob.vertex_groups.new(name=b.name)
    for i, w in enumerate(weights):
        for b, x in w:
            ob.vertex_groups[b].add([i], x, "REPLACE")
    ob.parent = arm
    ob.modifiers.new("Armature", "ARMATURE").object = arm
    return arm


def kaiju():
    parts = chain([((0, .3, 2.7), 1.75, O), ((0, -.05, 3.9), 2.05, O), ((0, -.1, 5.0), 1.95, O), ((0, -.1, 6.1), 1.7, (1.12, 1, 1)), ((0, -.35, 7.2), 1.15, O), ((0, -.7, 8.0), 1.2, O)])
    parts += [(0, -.9, 8.55, 1.5, (1.02, 1, .86)), (0, -.3, 8.6, 1.2, (1, 1, .9))]
    parts += chain([((0, -1.4, 8.5), 1.15, (1.05, 1, .75)), ((0, -2.75, 8.28), .92, (1.08, .9, .66))])
    parts += [(.42, -3.25, 8.55, .34, O), (-.42, -3.25, 8.55, .34, O)]
    for s in (1, -1):
        parts += [(.78 * s, -1.75, 9.15, .5, (1.1, 1.3, .7)), (.95 * s, -.7, 8.1, .75, O)]
        parts += chain([((1.3 * s, -.1, 6.45), .95, O), ((2.0 * s, -.25, 6.2), .85, O), ((2.75 * s, -.6, 5.2), .62, O), ((2.75 * s, -1.8, 4.85), .58, O)])
        parts += [(2.75 * s, -2.05, 4.8, .72, (1, .9, .8))]
        parts += chain([((1.2 * s, .2, 3.0), 1.35, O), ((1.6 * s, .1, 2.0), 1.05, O), ((1.7 * s, .1, .9), .82, O)])
        parts += chain([((1.7 * s, .15, .5), .85, (1, 1, .7)), ((1.8 * s, -1.25, .42), .85, (1.15, 1, .58))])
    parts += chain([(p, r, O) for p, r in TAIL])
    V, F = remesh(parts, .13, 5, 9000, "tmp")
    jaw = chain([((0, -1.0, 7.72), .85, (1.1, 1, .5)), ((0, -2.6, 7.5), .74, (1.12, 1, .46))])
    JV, JF = remesh(jaw, .1, 3, 900, "tmpj")

    base, dark, belly, line = lin("#1fa39a"), lin("#0f5a6b"), lin("#ffe3ac"), lin("#e9b973")

    def mix(a, b, t):
        t = max(0, min(1, t))
        return tuple(x + (y - x) * t for x, y in zip(a, b))

    def skin(p):
        back = max(0, (p.y + .2 + abs(p.x) * -.15) / 1.8) if p.y < 2.2 else (p.z - (2.9 - p.y * .22)) / 1.1
        c = mix(base, dark, back)
        if p.z < 1.0:
            c = mix(c, dark, (1.0 - p.z) * .7)
        k = math.sin(p.x * 5.1 + 1.3) * math.sin(p.y * 4.7) * math.sin(p.z * 4.3 + .7)
        if k > .45 and p.y > -.6:
            c = mix(c, lin("#5fd6bd"), .75)
        w = 1.35 - .12 * abs(p.z - 4.2)
        f = -.75 if p.z > 6.4 else -1.05
        if 2.0 < p.z < 7.5 and p.y < f and abs(p.x) < w:
            band = abs((p.z * 1.55) % 1 - .5) * 2
            e = min(1, (w - abs(p.x)) * 5) * min(1, (f - p.y) * 4)
            c = mix(c, mix(line, belly, min(1, band * 3)), e)
        return c

    verts, faces, cols, uvs, wts, sm = list(V), list(F), [skin] * len(F), [(0, 1)] * len(F), [seg_weights(v) for v in V], [True] * len(F)
    n = len(verts)
    verts += JV
    faces += [tuple(i + n for i in f) for f in JF]

    def jskin(p):
        return mix(lin("#b8383a"), base, 1 if p.z < 7.72 else 0) if abs(p.z - 7.72) > .02 else base
    cols += [jskin] * len(JF)
    uvs += [(0, 1)] * len(JF)
    wts += [[("jaw", 1)]] * len(JV)
    sm += [True] * len(JF)

    a = M()
    a.bone = "head"
    for s in (1, -1):
        a.sph(.95 * s, -1.95, 8.92, .43, (.8, 1, 1), 14, 10, "#fffbe8")
        a.sph(1.02 * s, -2.12, 8.92, .32, (.8, 1, 1), 12, 8, "#ff9a1f", glow=2)
        a.sph(1.07 * s, -2.24, 8.92, .23, (.7, 1, 1.25), 10, 8, "#1b1420")
        a.sph(1.14 * s, -2.42, 9.05, .07, O, 6, 4, "#ffffff", glow=2)
        a.xf = Matrix.Translation((.96 * s, -1.98, 9.2)) @ Euler((.25, .42 * s, -.25 * s)).to_matrix().to_4x4()
        a.box(0, 0, -.12, .95, .95, .3, "#0f5a6b", tint=1, taper=.8, rot=(0, 0, 0))
        a.xf = None
        a.cone((.62 * s, -.7, 9.6), (1.15 * s, .35, 10.9), .34, 8, "#fff0cf")
        a.cone((1.3 * s, -.5, 8.9), (2.05 * s, .25, 9.7), .27, 8, "#fff0cf")
        for i in range(5):
            y = -1.75 - i * .38
            a.cone((s * (1.02 - i * .07), y, 8.0), (s * (1.0 - i * .07), y - .03, 7.5 if i != 3 else 7.25), .16, 6, "#fffbe8")
    for x in (-.45, -.15, .15, .45):
        a.cone((x, -3.45, 7.98), (x, -3.5, 7.55), .13, 6, "#fffbe8")
    a.bone = "jaw"
    a.sph(0, -2.2, 7.82, .6, (.8, 1.7, .28), 10, 6, "#ff6b6b")
    for s in (1, -1):
        for i in range(4):
            y = -1.95 - i * .4
            a.cone((s * (.78 - i * .04), y, 7.72), (s * (.8 - i * .04), y, 8.08), .13, 6, "#fffbe8")
    for s, nme in ((1, "L"), (-1, "R")):
        a.bone = f"armL_{nme}"
        for i in range(3):
            x = 2.75 * s + (i - 1) * .42
            a.cone((x, -2.55, 4.75), (x + (i - 1) * .06, -3.25, 4.3), .2, 7, "#fff0cf")
        a.cone((2.2 * s, -2.2, 4.8), (1.85 * s, -2.75, 4.6), .17, 7, "#fff0cf")
        a.bone = f"foot_{nme}"
        for i in range(3):
            x = 1.8 * s + (i - 1) * .58
            a.cone((x, -1.95, .36), (x + (i - 1) * .08, -2.75, .1), .27, 7, "#fff0cf")

    # Dorsal plates: maple-leaf slabs that light up when rage builds
    def plate(p, up, h, bone, lat=0.0):
        a.bone = bone
        p, up = Vector(p), Vector(up).normalized()
        side = Vector((1, 0, 0))
        fwd = up.cross(side).normalized()
        pts = [(-.5, 0), (.5, 0), (.72, .36), (.5, .42), (.56, .72), (.26, .68), (0, 1.1), (-.22, .66), (-.5, .66), (-.42, .4), (-.66, .3)]
        n = len(pts)
        tilt = side * lat
        def at(u, v, o, k=1.0):
            return p + (fwd * (u * k) + (up + tilt * .55) * v) * h + side * o
        ring = [at(u, v, 0) for u, v in pts]
        cA, cB = at(0, .38, .17 * h), at(0, .38, -.17 * h)
        for i in range(n):
            j = (i + 1) % n
            hot = (pts[i][1] + pts[j][1]) / 2
            col = "#ffd23f" if hot > .62 else "#ff7a2f" if hot > .3 else "#e8432e"
            a.add([ring[i], ring[j], cA], [(0, 1, 2)], col, glow=3)
            a.add([ring[j], ring[i], cB], [(0, 1, 2)], col, glow=3)

    plate((0, .55, 8.9), (0, .8, .7), .9, "head")
    for p, up, h, b in (((0, 1.1, 7.35), (0, .9, .6), 1.35, "chest"), ((0, 1.55, 6.2), (0, 1, .45), 2.0, "chest"), ((0, 1.85, 4.8), (0, 1, .4), 2.35, "spine"),
                        ((0, 1.95, 3.5), (0, .8, .7), 1.8, "root")):
        plate(p, up, h, b)
        for s in (1, -1):
            plate((.75 * s, p[1] - .2, p[2] - .35), up, h * .55, b, s)
    for i in range(5):
        p, r = TAIL[i]
        q = Vector(p).lerp(Vector(TAIL[i + 1][0]), .4)
        if i:
            plate((0, q.y, q.z + r * .72), (0, .25, 1), 1.35 - i * .2, f"tail{i + 1}")
    n = len(verts)
    verts += a.v
    faces += [tuple(i + n for i in f) for f in a.f]
    cols += a.c
    uvs += a.uv
    wts += [[(b, 1)] for b in a.b]
    sm += [False] * len(a.f)
    return finish_character("kaiju", verts, faces, cols, uvs, wts, sm)


def mech():
    m = M()
    R_, W, G, Y = "#d8362a", "#f4ead9", "#4b515c", "#ffb52e"

    def bx(x, y, z, sx, sy, sz, c, t=1.0, rot=None, glow=0):
        m.box(x, y, z, sx, sy, sz, c, glow, 0, t, rot, False, True)
    m.bone = "root"
    bx(0, .1, 2.5, 2.6, 1.9, 1.1, G)
    bx(0, -.9, 2.3, 1.1, .5, 1.4, Y, .7)
    for s in (1, -1):
        bx(1.45 * s, .1, 2.6, .5, 2.2, 1.2, R_, .8)
    m.bone = "spine"
    m.cyl(0, .1, 3.5, 1.1, 1.0, 10, G)
    bx(0, 0, 4.1, 2.9, 2.1, 1.1, W, 1.18)
    m.bone = "chest"
    bx(0, 0, 5.2, 4.2, 2.8, 1.7, R_, .92)
    bx(0, -1.35, 5.4, 2.4, .5, 1.2, W, .85)
    m.cyl(0, -1.55, 5.95, .52, -.2, 14, Y, axis="y")
    m.cyl(0, -1.62, 5.95, .38, -.22, 14, "#7df0ff", axis="y", glow=3)
    bx(0, 0, 6.9, 2.6, 2, .5, G)
    for s in (1, -1):
        bx(1.15 * s, 1.6, 5.4, .9, .9, 2.4, G)
        m.cyl(1.15 * s, 1.9, 4.9, .45, .6, 10, "#ff8a2f", r2=.3, glow=3)
        m.cyl(1.35 * s, -.5, 7.2, .3, .3, 8, Y)
    bx(1.9, .9, 7.0, .9, 2.4, .9, G)
    for dx in (-.2, .2):
        for dz in (.25, .65):
            m.cyl(1.9 + dx, -.2, 7 + dz, .16, -.5, 8, Y, axis="y")
    m.bone = "head"
    bx(0, -.4, 7.4, 1.0, 1, .4, G)
    bx(0, -.5, 7.75, 1.7, 1.8, 1.3, W, .84)
    bx(0, -1.42, 8.2, 1.35, .2, .42, "#7df0ff", glow=3)
    bx(0, -1.38, 7.75, .7, .25, .35, R_)
    bx(0, -.5, 9.0, .3, 1.8, .7, R_, .7)
    for s in (1, -1):
        bx(.95 * s, -.4, 8, .3, .8, .8, R_)
        m.beam((.35 * s, -1.3, 8.95), (1.3 * s, -1.45, 10.1), .2, Y)
    m.bone = "jaw"
    bx(0, -1.15, 7.45, .9, .7, .35, G)
    for s, n in ((1, "L"), (-1, "R")):
        m.bone = f"armU_{n}"
        bx(2.6 * s, -.1, 5.9, 1.5, 2.0, 1.5, R_, .82)
        bx(2.65 * s, -.1, 7.2, 1.0, 1.4, .25, Y)
        m.beam((2.6 * s, -.2, 6.1), (2.8 * s, -.6, 5.0), .75, G)
        m.bone = f"armL_{n}"
        m.beam((2.75 * s, -.5, 5.1), (2.8 * s, -2.1, 4.7), 1.25, W)
        m.beam((2.75 * s, -1.1, 4.95), (2.8 * s, -1.5, 4.85), 1.42, Y)
        bx(2.8 * s, -2.75, 4.1, 1.35, 1.2, 1.25, R_, .9)
        for i in range(4):
            bx(2.8 * s + (i - 1.5) * .32, -3.4, 4.3, .26, .3, .8, G)
        m.bone = f"legU_{n}"
        m.beam((1.45 * s, .1, 3.0), (1.62 * s, .1, 1.9), 1.0, G)
        bx(1.6 * s, -.1, 2.05, 1.35, 1.5, 1.0, W, .9)
        m.bone = f"legL_{n}"
        bx(1.7 * s, .05, .6, 1.4, 1.5, 1.5, R_, .82)
        bx(1.7 * s, -.75, 1.4, .8, .4, .75, Y, .7)
        m.bone = f"foot_{n}"
        bx(1.75 * s, -.35, 0, 1.6, 2.8, .7, G, .82)
        bx(1.75 * s, -1.4, .1, 1.4, .8, .55, Y, .8)
    return finish_character("mech", m.v, m.f, m.c, m.uv, [[(b, 1)] for b in m.b], [False] * len(m.f), tail=False, ao=1.6)


# ---------------------------------------------------------------- build

bpy.ops.wm.read_factory_settings(use_empty=True)
MAT = bpy.data.materials.new("Toy")
MAT.use_nodes = True
nt = MAT.node_tree
bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
bsdf.inputs["Roughness"].default_value = .7
vc = nt.nodes.new("ShaderNodeVertexColor")
vc.layer_name = "Col"
nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])

for name, fn in BUILDINGS.items():
    mesh, pieces, inner = fn()
    fracture(make(name, mesh, 4.0), mesh, pieces, inner)
props()
kaiju()
mech()

os.makedirs(OUT, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "models.glb"), export_format="GLB", export_yup=True, export_apply=False,
                          export_animations=False, export_materials="NONE" if "--nomat" in argv else "EXPORT",
                          export_vertex_color="ACTIVE", export_skins=True, export_texcoords=True, export_normals=True)
with open(os.path.join(OUT, "models.glb"), "rb") as src, open(os.path.join(OUT, "models-embedded.js"), "w") as dst:
    dst.write('export default "' + base64.b64encode(src.read()).decode() + '";\n')
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
print("objects", len(bpy.data.objects), "tris", tris, "bytes", os.path.getsize(os.path.join(OUT, "models.glb")))

# Lay the originals out on a shelf so the .blend is pleasant to open
x = 0
for o in list(bpy.data.objects):
    if o.parent:
        continue
    if "__p" in o.name:
        o.hide_set(True)
        o.hide_render = True
        continue
    w = 30 if o.type == "ARMATURE" or o.name in BUILDINGS else 14
    o.location.x += x
    x += w if o.name != "mountain" else 200
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), "city_smash.blend"), compress=True)

# Vehicles and props: the perahu, the pickup truck, the crate, the bakul (rattan basket) and the tempayan (clay water jar).
import bmesh
import math

from lib import Asset, V


def _hull(L=2.25):
    W = lambda s: max(0.03, 0.75 * math.cos(math.pi / 2 * (abs(s) / L) ** 1.6) ** 0.7)
    zs = lambda s: 0.8 + (0.62 if s > 0 else 0.44) * (abs(s) / L) ** 3
    zk = lambda s: 0.0 + 0.5 * (abs(s) / L) ** 2.5
    return W, zs, zk


def perahu():
    """Traditional wooden perahu, 4.5 m long and 1.5 m wide: a lofted hull with a sheer that sweeps up at the bow (+x) and stern, painted bands, a plank deck at 0.8 m. Keel on the ground."""
    a = Asset("perahu")
    L = 2.25
    W, zs, zk = _hull(L)
    M, N = 8, 25
    ss = [-L + 2 * L * i / (N - 1) for i in range(N)]

    def pt(s, y, k, inner):
        u = k / (M - 1)
        hw = W(s) * u**0.6
        z = zk(s) + (zs(s) - zk(s)) * u
        if inner:
            hw = max(hw - 0.05, 0.0)
            z += 0.05
        return (s, y * hw, z)

    rings = []
    for s in ss:
        r = [pt(s, -1, k, False) for k in range(M)] + [pt(s, -1, k, True) for k in range(M - 1, -1, -1)] + [pt(s, 1, k, True) for k in range(1, M)] + [pt(s, 1, k, False) for k in range(M - 1, 0, -1)]
        rings.append(r)
    n = len(rings[0])
    vs = [[a.bm.verts.new(p) for p in r] for r in rings]
    seg = [[] for _ in range(n)]
    for ra, rb in zip(vs, vs[1:]):
        for j in range(n):
            seg[j].append(a.bm.faces.new([ra[j], ra[(j + 1) % n], rb[(j + 1) % n], rb[j]]))
    caps = [a.bm.faces.new(vs[0][::-1]), a.bm.faces.new(vs[-1])]
    allf = [f for g in seg for f in g] + caps
    bmesh.ops.recalc_face_normals(a.bm, faces=allf)
    zr = (0.0, 1.5)

    def col(j):
        # j indexes the ring: 0..M-1 outer left, M..2M-1 inner left, 2M.. inner right, then outer right back to the keel
        if j < M - 1 or j >= 4 * M - 4:  # outer both sides
            k = j if j < M - 1 else 4 * M - 3 - j
            return "keel" if k < 2 else "cream2" if k >= M - 2 else "hull"
        return "woodlt" if j in (M - 1, 3 * M - 2 + (M - 2)) else "wood"

    groups = {}
    for j in range(n):
        groups.setdefault(col(j), []).extend(seg[j])
    for c, fs in groups.items():
        a.tag(fs, c, zr)
    a.tag(caps, "cream2", zr)
    # plank deck at 0.8 m, wide enough for the hull inside, with seams and two thwarts
    ds = [-1.85 + 3.7 * i / 12 for i in range(13)]
    a.loft([[(s, -(W(s) - 0.07), 0.73), (s, (W(s) - 0.07), 0.73), (s, (W(s) - 0.07), 0.8), (s, -(W(s) - 0.07), 0.8)] for s in ds], "plank")
    for i in range(1, 13):
        s = ds[i]
        a.box(s - 0.015, -(W(s) - 0.08), 0.8, s + 0.015, (W(s) - 0.08), 0.812, "wood")
    for s in (-0.7, 0.8):
        a.box(s - 0.12, -(W(s) - 0.05), 0.8, s + 0.12, (W(s) - 0.05), 0.9, "woodlt")
    # prow and stern ornaments, a coiled rope, a paddle (dayung)
    a.sph(L - 0.02, 0, zs(L) + 0.05, 0.1, "cream2", sub=1)
    a.cyl(-L + 0.02, 0, zs(-L), 0.05, 0.02, 0.22, 6, "cream2")
    a.torus(-1.2, 0.2, 0.83, 0.16, 0.035, "rope", segs=14, tube=5)
    a.beam((-0.4, 0.3, 0.83), (1.2, 0.34, 0.9), 0.05, 0.05, "wood")
    a.box(1.15, 0.2, 0.86, 1.6, 0.46, 0.9, "woodlt", rz=0.1)
    return a.build()


def truck():
    """Pickup truck, 4.8 m long (nose +x, bed -x), 1.9 m wide, cab roof 1.7 m, bed rim 0.95 m: a teal body, a tarp-covered load, round wheels. Wheels on the ground."""
    a = Asset("truck")
    for sx, wx in ((1, 1.45), (-1, -1.35)):
        for sy in (-1, 1):
            y = sy * 0.82
            a.cylx(wx, y, 0.37, 0.37, 0.27, 14, "tire", axis="y")
            a.cylx(wx, y + sy * 0.015, 0.37, 0.2, 0.28, 10, "chrome", axis="y")
            a.cylx(wx, sy * 0.93, 0.4, 0.43, 0.08, 14, "black", axis="y")
    a.box(-2.3, -0.9, 0.35, 2.3, 0.9, 0.58, "dark")
    # hood, grille, bumpers, lights
    a.box(1.5, -0.94, 0.55, 2.35, 0.94, 0.98, "teal")
    a.box(2.33, -0.6, 0.62, 2.4, 0.6, 0.9, "black")
    for z in (0.68, 0.76, 0.84):
        a.box(2.36, -0.58, z, 2.42, 0.58, z + 0.03, "chrome")
    a.box(2.3, -0.93, 0.38, 2.47, 0.93, 0.56, "chrome")
    for sy in (-1, 1):
        a.box(2.32, sy * 0.7 - 0.14, 0.74, 2.38, sy * 0.7 + 0.14, 0.9, "yellow", glow=True)
        a.box(-2.42, sy * 0.78 - 0.1, 0.7, -2.36, sy * 0.78 + 0.1, 0.86, "red")
    a.box(-2.5, -0.93, 0.38, -2.33, 0.93, 0.56, "chrome")
    a.box(-2.4, -0.2, 0.6, -2.35, 0.2, 0.72, "white")
    # cab: lower body, glass greenhouse with a raked windscreen, roof
    a.box(0.1, -0.95, 0.55, 1.5, 0.95, 1.1, "teal")
    a.frustum(0.8, 0, 1.1, 1.4, 1.84, 1.65, 0.95, 1.7, "black", off=(-0.12, 0))
    a.frustum(0.8, 0, 1.1, 1.4, 1.84, 1.1, 1.4, 1.84, "teal")
    a.box(0.1, -0.93, 1.62, 1.35, 0.93, 1.7, "teal")
    for sy in (-1, 1):
        a.beam((1.5, sy * 0.92, 1.1), (1.25, sy * 0.85, 1.65), 0.06, 0.06, "teal")
        a.beam((0.1, sy * 0.92, 1.1), (0.15, sy * 0.85, 1.65), 0.07, 0.07, "teal")
        a.box(1.35, sy * 1.0 - 0.04, 1.0, 1.5, sy * 1.0 + 0.04, 1.16, "black")
        a.box(0.7, sy * 0.96, 0.7, 0.95, sy * 0.975, 0.76, "chrome")
    # bed: sides, tailgate, headboard, tarp-covered load with ropes
    for sy in (-1, 1):
        a.box(-2.3, sy * 0.95 - (0.1 if sy > 0 else 0), 0.55, 0.1, sy * 0.95 + (0 if sy > 0 else 0.1), 0.95, "teal")
    a.box(-2.3, -0.95, 0.55, -2.2, 0.95, 0.95, "teal")
    a.box(0.0, -0.95, 0.55, 0.1, 0.95, 1.15, "teal")
    a.box(-2.2, -0.85, 0.6, 0.0, 0.85, 0.95, "blue")
    for x in (-1.9, -1.3, -0.7):
        a.box(x, -0.86, 0.9, x + 0.05, 0.86, 0.97, "rope")
    return a.build()


def crate(name="crate"):
    """A 0.8 m slatted wooden crate: dark core, three proud boards per face, corner posts and a lid of boards."""
    a = Asset(name)
    s = 0.8
    a.box(0.02, 0.02, 0.02, s - 0.02, s - 0.02, s - 0.04, "dark")
    for k in range(3):
        z = 0.06 + k * 0.23
        for (x0, y0, x1, y1) in ((0.0, 0.0, s, 0.04), (0.0, s - 0.04, s, s), (0.0, 0.04, 0.04, s - 0.04), (s - 0.04, 0.04, s, s - 0.04)):
            a.box(x0, y0, z, x1, y1, z + 0.2, "wood" if k % 2 == 0 else "woodlt")
    for x in (0.0, s - 0.1):
        for y in (0.0, s - 0.1):
            a.box(x, y, 0, x + 0.1, y + 0.1, s - 0.02, "post")
    for i in range(4):
        a.box(0.0, 0.03 + i * 0.19, s - 0.06, s, 0.03 + i * 0.19 + 0.17, s, "woodlt" if i % 2 else "wood")
    a.box(0.0, 0.0, 0.0, s, s, 0.04, "post")
    obj = a.build()
    obj.location = (0, 0, 0)
    # centre on x/y so it tiles and rotates about its middle
    for v in obj.data.vertices:
        v.co.x -= s / 2
        v.co.y -= s / 2
    return obj


def bakul():
    """Woven rattan basket (bakul rotan) with bands, a rim, two handles and fruit."""
    a = Asset("bakul")
    a.cyl(0, 0, 0, 0.2, 0.3, 0.4, 12, "rattan")
    for z, r in ((0.08, 0.215), (0.2, 0.25), (0.32, 0.285)):
        a.torus(0, 0, z, r, 0.022, "rattandk", segs=14, tube=5)
    a.torus(0, 0, 0.4, 0.3, 0.03, "rattandk", segs=14, tube=5)
    for sx in (-1, 1):
        a.torus(sx * 0.3, 0, 0.5, 0.11, 0.018, "rattandk", segs=10, tube=4)
    for i, c in enumerate(("red", "yellow", "green", "coral", "yellow", "red")):
        t = i / 6 * math.tau
        a.sph(0.14 * math.cos(t), 0.14 * math.sin(t), 0.42, 0.1, c, sub=1)
    a.sph(0, 0, 0.5, 0.11, "green", sub=1)
    return a.build()


def tempayan():
    """Clay water jar (tempayan): lathe-turned profile, a dark rim band and a cream decorative band. About 0.8 m tall."""
    a = Asset("tempayan")
    prof = [(0.0, 0.0), (0.2, 0.0), (0.32, 0.1), (0.4, 0.3), (0.38, 0.5), (0.27, 0.66), (0.2, 0.72), (0.23, 0.78), (0.21, 0.82), (0.0, 0.8)]
    seg = 16
    rings = [[(r * math.cos(t), r * math.sin(t), z) for t in [math.tau * i / seg for i in range(seg)]] for r, z in prof[1:-1]]
    c0, c1 = a.bm.verts.new((0, 0, 0)), a.bm.verts.new((0, 0, 0.8))
    vs = [[a.bm.verts.new(p) for p in r] for r in rings]
    fs = [[] for _ in range(len(vs) - 1)]
    for i, (ra, rb) in enumerate(zip(vs, vs[1:])):
        for j in range(seg):
            fs[i].append(a.bm.faces.new([ra[j], ra[(j + 1) % seg], rb[(j + 1) % seg], rb[j]]))
    bot = [a.bm.faces.new([c0, vs[0][(j + 1) % seg], vs[0][j]]) for j in range(seg)]
    top = [a.bm.faces.new([c1, vs[-1][j], vs[-1][(j + 1) % seg]]) for j in range(seg)]
    allf = [f for g in fs for f in g] + bot + top
    bmesh.ops.recalc_face_normals(a.bm, faces=allf)
    cols = ["clay", "clay", "cream2", "claydk", "clay", "clay", "claydk", "claydk"]
    for i, g in enumerate(fs):
        a.tag(g, cols[i % len(cols)], (0, 0.85))
    a.tag(bot, "claydk", (0, 0.85))
    a.tag(top, "dark", (0, 0.85))
    return a.build(bevel=0)


def tower():
    """Wooden water tower, 3 x 2.6 m, deck at 3.2 m: planked base with cross bracing and a ladder, a railed deck and a blue tank with iron hoops at the back (+Y). Front = -Y."""
    a = Asset("tower")
    a.box(-1.5, -1.3, 0, 1.5, 1.3, 3.0, "plank")
    for z in [0.15 + 0.3 * i for i in range(10)]:
        a.box(-1.53, -1.33, z, 1.53, 1.33, z + 0.04, "wood")
    for sx in (-1, 1):
        for sy in (-1, 1):
            a.cyl(sx * 1.42, sy * 1.22, 0, 0.13, 0.13, 3.05, 8, "post", rot=math.pi / 8)
    a.beam((-1.3, -1.33, 0.2), (1.3, -1.33, 2.8), 0.1, 0.06, "woodlt")
    a.beam((1.3, -1.33, 0.2), (-1.3, -1.33, 2.8), 0.1, 0.06, "woodlt")
    for z in [0.35 + 0.35 * i for i in range(8)]:  # a ladder against the front
        a.box(-0.28, -1.4, z, 0.28, -1.36, z + 0.05, "wood")
    for sx in (-0.28, 0.28):
        a.box(sx - 0.03, -1.42, 0.1, sx + 0.03, -1.36, 3.2, "wood")
    a.box(-1.62, -1.42, 3.0, 1.62, 1.42, 3.2, "woodlt")
    a.box(-1.65, -1.45, 3.15, 1.65, 1.45, 3.2, "wood")
    for sx in (-1.55, 1.55):
        for sy in (-1.35, 0.0, 1.35):
            a.cyl(sx, sy, 3.2, 0.05, 0.05, 0.9, 6, "post")
    a.beam((-1.55, 1.35, 4.05), (1.55, 1.35, 4.05), 0.06, 0.06, "post")
    for sx in (-1.55, 1.55):
        a.beam((sx, -1.35, 4.05), (sx, 1.35, 4.05), 0.06, 0.06, "post")
    a.cyl(0, 0.7, 3.2, 0.7, 0.7, 1.3, 14, "blue")
    for z in (3.45, 3.85, 4.25):
        a.torus(0, 0.7, z, 0.71, 0.03, "black", segs=16, tube=4)
    a.cyl(0, 0.7, 4.5, 0.74, 0.3, 0.3, 14, "zincdk")
    a.cyl(0, 0.7, 4.8, 0.08, 0.08, 0.15, 6, "black")
    return a.build()


def fencepost():
    """A 1.0 m fence post (kampong style: octagonal, with a pointed cap), base on the ground."""
    a = Asset("fencepost")
    a.cyl(0, 0, 0, 0.08, 0.07, 0.95, 8, "post", rot=math.pi / 8)
    a.cyl(0, 0, 0.95, 0.1, 0.0, 0.14, 8, "woodlt", rot=math.pi / 8)
    return a.build(bevel=0)


def fencerail():
    """A 1.5 m rail between two posts, along x, centred, resting at the height it hangs on the fence (0.55 m)."""
    a = Asset("fencerail")
    a.box(-0.75, -0.025, 0.2, 0.75, 0.025, 0.28, "wood")
    a.box(-0.75, -0.025, 0.62, 0.75, 0.025, 0.7, "wood")
    return a.build(bevel=0)


def lamppost():
    """A 2.6 m iron lamp post with a bracket arm and a glowing lantern."""
    a = Asset("lamppost")
    a.cyl(0, 0, 0, 0.11, 0.11, 0.2, 8, "stone", rot=math.pi / 8)
    a.cyl(0, 0, 0.2, 0.07, 0.05, 2.35, 8, "black", rot=math.pi / 8)
    a.beam((0, 0, 2.5), (0.0, 0.0, 2.6), 0.06, 0.06, "black")
    a.cyl(0, 0, 2.28, 0.13, 0.13, 0.3, 8, "yellow", glow=True)
    a.cyl(0, 0, 2.58, 0.19, 0.03, 0.14, 8, "black", rot=math.pi / 8)
    a.cyl(0, 0, 2.2, 0.14, 0.14, 0.08, 8, "black", rot=math.pi / 8)
    return a.build()

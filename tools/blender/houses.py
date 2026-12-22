# Buildings: the Rumah Melayu, the bangsal (open carport), the pondok / gerai (stall) and the Kampong Ayer water houses.
import math

from lib import Asset, V

Z = V(0, 0, 1)


def fb(a, F, u0, u1, n0, n1, z0, z1, col, glow=False):
    """A box on a wall: u along the wall, n out of it, z up. F = (origin, U, N)."""
    O, U, N = F
    return a.pbox(O + U * u0 + N * n0 + Z * z0, U * (u1 - u0), N * (n1 - n0), Z * (z1 - z0), col, glow=glow)


def louver_leaf(a, F, u0, u1, z0, z1, col="woodlt", frame="post"):
    """A shutter leaf: two stiles and slanted slats (a tingkap kayu leaf)."""
    O, U, N = F
    fb(a, F, u0, u0 + 0.05, 0.02, 0.09, z0, z1, frame)
    fb(a, F, u1 - 0.05, u1, 0.02, 0.09, z0, z1, frame)
    z = z0 + 0.04
    while z < z1 - 0.12:
        a.pbox(O + U * (u0 + 0.05) + N * 0.03 + Z * z, U * (u1 - u0 - 0.1), N * 0.07 + Z * 0.1, N * 0.012, col)
        z += 0.1
    fb(a, F, u0, u1, 0.02, 0.07, z0, z0 + 0.05, frame)
    fb(a, F, u0, u1, 0.02, 0.07, z1 - 0.05, z1, frame)


def window(a, F, u, z0, h, w, shutters=True):
    """A tall window: frame, glowing pane, sill, a carved vent board on top and open louvered shutters either side."""
    fb(a, F, u - w / 2, u + w / 2, 0.0, 0.035, z0, z0 + h, "cream2", glow=True)
    for s in (-1, 1):
        fb(a, F, u + s * (w / 2 + 0.03) - 0.04, u + s * (w / 2 + 0.03) + 0.04, 0, 0.1, z0 - 0.04, z0 + h + 0.06, "post")
    fb(a, F, u - w / 2 - 0.06, u + w / 2 + 0.06, 0, 0.1, z0 + h, z0 + h + 0.1, "post")
    fb(a, F, u - w / 2 - 0.16, u + w / 2 + 0.16, 0, 0.18, z0 - 0.1, z0 - 0.02, "trim")
    for k in (-1, 0, 1):  # little carved vent holes above the head board
        fb(a, F, u + k * w * 0.28 - 0.06, u + k * w * 0.28 + 0.06, 0, 0.06, z0 + h + 0.14, z0 + h + 0.26, "dark")
    fb(a, F, u - w / 2 - 0.06, u + w / 2 + 0.06, 0, 0.05, z0 + h + 0.1, z0 + h + 0.3, "trim")
    for k in (-1, 0, 1):
        fb(a, F, u + k * w * 0.28 - 0.05, u + k * w * 0.28 + 0.05, 0.05, 0.065, z0 + h + 0.15, z0 + h + 0.25, "dark")
    if shutters:
        for s in (-1, 1):
            ua = u + s * (w / 2 + 0.11)
            ub = ua + s * (w / 2 + 0.02)
            louver_leaf(a, F, min(ua, ub), max(ua, ub), z0 - 0.02, z0 + h + 0.04)


def fascia(a, length, edge, z, rz, col="trim"):
    """Scalloped hanging fascia (papan cantik) along an eave: a board with a row of pointed teeth, built along x at y=edge, turned by rz about the origin."""
    n0 = len(a.bm.verts)
    a.box(-length / 2, edge - 0.03, z, length / 2, edge + 0.03, z + 0.22, col)
    t = -length / 2 + 0.2
    while t < length / 2 - 0.15:
        a.prism([(t - 0.17, z), (t + 0.17, z), (t, z - 0.2)], edge - 0.03, edge + 0.03, col)
        t += 0.4
    if rz:
        import bmesh
        from mathutils import Matrix

        vs = [v for i, v in enumerate(a.bm.verts) if i >= n0]
        bmesh.ops.rotate(a.bm, verts=vs, cent=(0, 0, 0), matrix=Matrix.Rotation(rz, 3, "Z"))


def lattice(a, x0, x1, y, z0, z1, along="x", col="woodlt", step=0.3):
    """Pagar musang: a lattice railing panel with top and bottom rails, between two points on the x (or y) axis."""
    P = (lambda t, z: (t, y, z)) if along == "x" else (lambda t, z: (y, t, z))
    a.beam(P(x0, z1 - 0.05), P(x1, z1 - 0.05), 0.07, 0.07, "post")
    a.beam(P(x0, z0 + 0.05), P(x1, z0 + 0.05), 0.07, 0.05, "post")
    h = z1 - z0 - 0.1
    t = x0
    while t < x1 - 0.02:
        e = min(t + h, x1)
        zz = z0 + 0.05 + (e - t)
        a.beam(P(t, z0 + 0.05), P(e, zz), 0.035, 0.035, col)
        a.beam(P(t, z1 - 0.05), P(e, z1 - 0.05 - (e - t)), 0.035, 0.035, col)
        t += step


def posts8(a, x, y, z0, z1, r, col="post"):
    """A chamfered (octagonal) timber post with a plinth and a capital."""
    a.cyl(x, y, z0, r, r, z1 - z0, 8, col, rot=math.pi / 8)
    a.box(x - r * 1.5, y - r * 1.5, z0, x + r * 1.5, y + r * 1.5, z0 + 0.1, "post")
    a.box(x - r * 1.5, y - r * 1.5, z1 - 0.1, x + r * 1.5, y + r * 1.5, z1, "post")


def rumah():
    """Rumah Melayu: 8 x 7 m, floor 0.8 m up on stilts, serambi (open veranda) in front, steep two-tier hip roof with 0.6 m eaves. Front = -Y."""
    a = Asset("rumah")
    # stilts (tiang) on stone footings, a dark crawl space between them
    a.box(-3.7, -3.1, 0.12, 3.7, 3.3, 0.6, "dark")
    for x in (-3.6, -1.8, 0, 1.8, 3.6):
        for y in (-3.3, -1.2, 0.9, 3.3):
            a.cyl(x, y, 0, 0.2, 0.2, 0.1, 8, "stone", rot=math.pi / 8)
            a.cyl(x, y, 0.1, 0.12, 0.12, 0.62, 8, "post", rot=math.pi / 8)
    # floor frame and deck
    a.box(-4, -3.5, 0.5, 4, 3.5, 0.66, "wood")
    a.box(-4.04, -3.54, 0.62, 4.04, 3.54, 0.74, "plank")
    a.box(-4, -3.5, 0.74, 4, 3.5, 0.8, "wood")
    x = -3.9
    k = 0
    while x < 3.9:  # plank lines on the serambi floor
        a.box(x, -3.45, 0.8, x + 0.18, -1.15, 0.812, "woodlt" if k % 2 else "wood")
        x += 0.2
        k += 1
    # front stairs (tangga): three treads, risers, two stringers, a handrail
    for i in range(3):
        top = 0.6 - 0.2 * i
        y0, y1 = -3.5 - 0.3 * (i + 1), -3.5 - 0.3 * i
        a.box(-0.8, y0, top - 0.05, 0.8, y1 + 0.02, top, "woodlt")
        a.box(-0.8, y0 + 0.02, top - 0.2, 0.8, y0 + 0.05, top - 0.05, "wood")
    for sx in (-1, 1):
        a.beam((sx * 0.84, -3.5, 0.72), (sx * 0.84, -4.45, 0.02), 0.06, 0.2, "post")
        posts8(a, sx * 0.84, -3.62, 0.8, 1.55, 0.04)
        a.beam((sx * 0.84, -3.62, 1.55), (sx * 0.84, -4.42, 0.9), 0.06, 0.06, "post")
        a.cyl(sx * 0.84, -4.42, 0, 0.04, 0.04, 0.9, 6, "post")
    # enclosed rooms: planked walls with battens and a belt of trim
    a.box(-3.9, -1.1, 0.8, 3.9, 3.4, 3.2, "wall")
    a.box(-3.93, -1.13, 0.8, 3.93, 3.43, 1.0, "post")
    a.box(-3.93, -1.13, 3.0, 3.93, 3.43, 3.2, "trim")
    for F, n in (((V(0, -1.1, 0), V(1, 0, 0), V(0, -1, 0)), 8), ((V(0, 3.4, 0), V(-1, 0, 0), V(0, 1, 0)), 8), ((V(3.9, 1.15, 0), V(0, 1, 0), V(1, 0, 0)), 4.5), ((V(-3.9, 1.15, 0), V(0, -1, 0), V(-1, 0, 0)), 4.5)):
        u = -n / 2 + 0.25
        while u < n / 2 - 0.1:
            fb(a, F, u, u + 0.05, 0, 0.03, 1.0, 3.0, "batten")
            u += 0.5
    for sx in (-1, 1):
        for sy in (-1.1, 3.4):
            posts8(a, sx * 3.9, sy, 0.8, 3.2, 0.1)
    front = (V(0, -1.1, 0), V(1, 0, 0), V(0, -1, 0))
    back = (V(0, 3.4, 0), V(-1, 0, 0), V(0, 1, 0))
    right = (V(3.9, 1.15, 0), V(0, 1, 0), V(1, 0, 0))
    left = (V(-3.9, 1.15, 0), V(0, -1, 0), V(-1, 0, 0))
    # recessed paneled double door, 2.2 m high
    fb(a, front, -0.62, 0.62, 0, 0.04, 0.8, 3.02, "dark")
    for s in (-1, 1):
        fb(a, front, s * 0.58 - 0.06, s * 0.58 + 0.06, 0, 0.12, 0.8, 3.1, "post")
    fb(a, front, -0.7, 0.7, 0, 0.12, 3.0, 3.14, "post")
    for u0, u1 in ((-0.52, -0.01), (0.01, 0.52)):
        fb(a, front, u0, u1, 0.01, 0.07, 0.82, 2.98, "door")
        fb(a, front, u0 + 0.07, u1 - 0.07, 0.07, 0.1, 0.95, 1.85, "plank")
        fb(a, front, u0 + 0.07, u1 - 0.07, 0.07, 0.1, 2.0, 2.85, "plank")
    for s in (-1, 1):
        fb(a, front, s * 0.07 - 0.02, s * 0.07 + 0.02, 0.07, 0.13, 1.85, 2.0, "yellow")
    for ux in (-2.4, 2.4):
        window(a, front, ux, 1.6, 1.4, 0.8)
    for ux in (-1.5, 1.5):
        window(a, back, ux, 1.6, 1.4, 0.8)
    for F in (left, right):
        for ux in (-1.1, 1.1):
            window(a, F, ux, 1.6, 1.4, 0.8)
    # serambi: chamfered posts, lattice railings (pagar musang), a tie beam, a lantern
    px = (-3.85, -2.3, -1.05, 1.05, 2.3, 3.85)
    for x in px:
        posts8(a, x, -3.4, 0.8, 3.2, 0.11)
    a.box(-4.0, -3.55, 3.0, 4.0, -3.25, 3.2, "post")
    lattice(a, -3.85, -1.05, -3.4, 0.8, 1.7)
    lattice(a, 1.05, 3.85, -3.4, 0.8, 1.7)
    for sx in (-3.85, 3.85):
        lattice(a, -3.4, -1.15, sx, 0.8, 1.7, along="y")
    a.beam((1.9, -3.4, 3.0), (1.9, -3.4, 2.75), 0.02, 0.02, "dark")
    a.cyl(1.9, -3.4, 2.5, 0.1, 0.1, 0.25, 8, "yellow", glow=True)
    a.cyl(1.9, -3.4, 2.75, 0.13, 0.04, 0.06, 8, "dark")
    # roof: lower hip tier, a vent band, upper hip tier, ridge caps, finials
    a.frustum(0, 0, 3.2, 9.2, 8.2, 4.5, 6.4, 5.4, "tile")
    a.frustum(0, 0, 3.15, 9.2, 8.2, 3.2, 9.2, 8.2, "ridge")
    a.box(-3.0, -2.5, 4.4, 3.0, 2.5, 4.97, "dark")
    for x in [-2.8 + 0.4 * i for i in range(15)]:
        for y in (-2.52, 2.52):
            a.box(x, y - 0.03, 4.5, x + 0.08, y + 0.03, 4.9, "woodlt")
    a.frustum(0, 0, 4.9, 6.9, 5.9, 6.4, 2.3, 0.35, "tile2")
    a.frustum(0, 0, 4.85, 6.9, 5.9, 4.9, 6.9, 5.9, "ridge")
    for sx in (-1, 1):
        for sy in (-1, 1):
            a.beam((sx * 4.6, sy * 4.1, 3.2), (sx * 3.2, sy * 2.7, 4.5), 0.16, 0.12, "ridge")
            a.beam((sx * 3.45, sy * 2.95, 4.9), (sx * 1.15, sy * 0.17, 6.4), 0.16, 0.12, "ridge")
    a.box(-1.45, -0.2, 6.35, 1.45, 0.2, 6.5, "ridge")
    for sx in (-1, 1):
        a.cyl(sx * 1.35, 0, 6.5, 0.07, 0.015, 0.55, 6, "ridge")
        a.sph(sx * 1.35, 0, 6.5, 0.1, "ridge", sub=1)
    # tile ribs on the slopes
    for (w0, d0, w1, d1, z0, z1, col) in ((9.2, 8.2, 6.4, 5.4, 3.2, 4.5, "tile2"), (6.9, 5.9, 2.3, 0.35, 4.9, 6.4, "ridge")):
        for s in (-1, 1):
            for i in range(-int(w0 / 0.7) // 2, int(w0 / 0.7) // 2 + 1):
                t = i * 0.7 / (w0 / 2)
                if abs(t) < 0.97:
                    a.beam((t * w0 / 2, s * d0 / 2, z0), (t * w1 / 2, s * d1 / 2, z1), 0.05, 0.04, col)
            for i in range(-int(d0 / 0.7) // 2, int(d0 / 0.7) // 2 + 1):
                t = i * 0.7 / (d0 / 2)
                if abs(t) < 0.97:
                    a.beam((s * w0 / 2, t * d0 / 2, z0), (s * w1 / 2, t * d1 / 2, z1), 0.05, 0.04, col)
    # scalloped fascia (papan cantik) round the lower eave
    fascia(a, 9.2, -4.1, 3.0, 0)
    fascia(a, 9.2, 4.1, 3.0, math.pi)
    fascia(a, 8.2, -4.6, 3.0, math.pi / 2)
    fascia(a, 8.2, -4.6, 3.0, -math.pi / 2)
    vent_slats(a)
    return a.build()


def vent_slats(a):
    """(rumah) slats on the side faces of the roof vent band."""
    for x in (-3.03, 3.0):
        for y in [-2.3 + 0.4 * i for i in range(12)]:
            a.box(x - 0.01, y, 4.5, x + 0.04, y + 0.08, 4.9, "woodlt")


def gable(a, L, D, z0, rise, col, rib, ov=0.6, thick=0.1, rstep=0.3, ribs=True, barge="woodlt"):
    """Pitched roof, ridge along x, centred on the origin. L x D is the footprint inside the eaves, ov the overhang, rise the height of the ridge above the eave."""
    hw, hl = D / 2 + ov, L / 2 + ov
    for sg in (-1, 1):
        nn = V(0, sg * rise, hw).normalized() * thick
        e = V(-hl, sg * hw, z0)
        up = V(0, -sg * hw, rise)
        a.pbox(e, V(2 * hl, 0, 0), up, nn, col)
        if ribs:
            x = -hl + rstep / 2
            while x < hl:
                a.beam(e + V(x + hl, 0, 0) + nn, e + V(x + hl, 0, 0) + nn + up, 0.05, 0.045, rib)
                x += rstep
        for sx in (-1, 1):
            a.beam((sx * hl, sg * hw, z0), (sx * hl, 0, z0 + rise), 0.06, 0.22, barge)
    a.box(-hl - 0.05, -0.22, z0 + rise + 0.03, hl + 0.05, 0.22, z0 + rise + 0.16, "ridge")
    for sg in (-1, 1):
        a.box(-hl, sg * hw - 0.03, z0 - 0.02, hl, sg * hw + 0.03, z0 + 0.2, barge)
    return hw, hl


def gable_tri(a, x_pos, D, z0, rise, col, ov=0.0):
    """Infill triangle under a gable end at x = x_pos (built in the XZ plane and turned: original x becomes y)."""
    import bmesh
    from mathutils import Matrix

    n0 = len(a.bm.verts)
    hw = D / 2 + ov
    a.prism([(-hw, z0), (hw, z0), (0, z0 + rise)], -x_pos - 0.04, -x_pos + 0.04, col)
    vs = [v for i, v in enumerate(a.bm.verts) if i >= n0]
    bmesh.ops.rotate(a.bm, verts=vs, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "Z"))


def bangsal():
    """Open timber carport: 7 x 5 m, six heavy posts with knee braces, corrugated zinc gable roof (0.6 m eaves, eave at 3.6 m). Front = -Y."""
    a = Asset("bangsal")
    a.box(-3.75, -2.75, 0, 3.75, 2.75, 0.07, "concrete")
    xs = (-3.2, 0, 3.2)
    for x in xs:
        for y in (-2.2, 2.2):
            a.cyl(x, y, 0.07, 0.3, 0.26, 0.28, 8, "stone", rot=math.pi / 8)
            a.cyl(x, y, 0.35, 0.17, 0.17, 3.25, 8, "post", rot=math.pi / 8)
            a.box(x - 0.26, y - 0.26, 3.2, x + 0.26, y + 0.26, 3.3, "post")
    for y in (-2.2, 2.2):
        a.box(-3.7, y - 0.13, 3.3, 3.7, y + 0.13, 3.62, "wood")
    for x in xs:
        a.box(x - 0.12, -2.45, 3.3, x + 0.12, 2.45, 3.58, "wood")
    for x in xs:  # knee braces, both ways
        for y in (-2.2, 2.2):
            for dx in ((1,) if x < 0 else (-1,) if x > 0 else (-1, 1)):
                a.beam((x, y, 2.55), (x + dx * 0.95, y, 3.3), 0.12, 0.14, "post")
            a.beam((x, y, 2.55), (x, y * 0.58, 3.3), 0.12, 0.14, "post")
    # a low back wall of planks and a shelf: the workshop corner
    a.box(-3.4, 2.3, 0.07, 3.4, 2.42, 1.5, "plank")
    for x in [-3.3 + 0.3 * i for i in range(23)]:
        a.box(x, 2.28, 0.07, x + 0.05, 2.32, 1.5, "batten")
    gable(a, 7.0, 4.4, 3.6, 2.0, "zinc", "zincdk", ribs=True, rstep=0.28)
    gable_tri(a, 3.55, 4.4, 3.62, 1.9, "plank", 0.45)
    gable_tri(a, -3.55, 4.4, 3.62, 1.9, "plank", 0.45)
    for t in [-2.5 + 0.4 * i for i in range(13)]:
        h = 1.7 - abs(t) * 1.7 / 2.65
        if h > 0.15:
            for sx in (-1, 1):
                a.box(sx * 3.6 - 0.02, t - 0.03, 3.63, sx * 3.6 + 0.04, t + 0.03, 3.63 + h, "batten")
    a.cyl(0, -1.2, 4.1, 0.14, 0.14, 0.3, 8, "yellow", glow=True)
    a.beam((0, -1.2, 4.4), (0, -1.2, 4.9), 0.02, 0.02, "dark")
    return a.build()


def pondok():
    """Gerai / pondok: a 5 x 3.5 m raised stall (deck 0.8 m) with a timber counter, side railings, a pitched tile roof and a striped cloth awning. Front = -Y."""
    a = Asset("pondok")
    a.box(-2.3, -1.5, 0.1, 2.3, 1.5, 0.62, "dark")
    for x in (-2.3, 0, 2.3):
        for y in (-1.55, 1.55):
            a.cyl(x, y, 0, 0.18, 0.18, 0.1, 8, "stone", rot=math.pi / 8)
            a.cyl(x, y, 0.1, 0.12, 0.12, 0.62, 8, "post", rot=math.pi / 8)
    a.box(-2.5, -1.75, 0.5, 2.5, 1.75, 0.66, "wood")
    a.box(-2.54, -1.79, 0.62, 2.54, 1.79, 0.8, "plank")
    for x in [-2.45 + 0.2 * i for i in range(25)]:
        a.box(x, -1.7, 0.8, x + 0.18, 1.7, 0.812, "woodlt" if int(round((x + 2.45) / 0.2)) % 2 else "wood")
    a.box(1.1, -2.1, 0, 2.1, -1.75, 0.4, "woodlt")  # one step down to the yard
    for x, y in ((-2.4, -1.65), (0.95, -1.65), (2.4, -1.65), (-2.4, 1.65), (2.4, 1.65), (0, 1.65)):
        posts8(a, x, y, 0.8, 3.0, 0.1)
    for y in (-1.65, 1.65):
        a.box(-2.55, y - 0.1, 2.8, 2.55, y + 0.1, 3.0, "post")
    # back wall of planks, low side walls with lattice, a shelf with jars and fruit
    a.box(-2.4, 1.6, 0.8, 2.4, 1.72, 2.6, "plank")
    for x in [-2.35 + 0.3 * i for i in range(17)]:
        a.box(x, 1.58, 0.8, x + 0.05, 1.62, 2.6, "batten")
    for sx in (-2.4, 2.4):
        lattice(a, -1.65, 1.65, sx, 0.8, 1.6, along="y")
    for z in (1.5, 2.1):
        a.box(-2.2, 1.2, z, 2.2, 1.6, z + 0.05, "wood")
    for i in range(9):
        x = -2.0 + i * 0.5
        a.cyl(x, 1.4, 1.55, 0.11, 0.1, 0.22 + (i % 3) * 0.04, 8, ("clay", "yellow", "green", "hullbl")[i % 4])
        a.sph(x + 0.12, 1.4, 2.2, 0.1, ("red", "yellow", "green")[i % 3], sub=1)
    # counter and signboard
    a.box(-2.4, -1.75, 0.8, 0.95, -1.3, 1.62, "wood")
    for x in [-2.3 + 0.3 * i for i in range(10)]:
        a.box(x, -1.78, 0.9, x + 0.05, -1.74, 1.6, "batten")
    a.box(-2.5, -1.95, 1.62, 1.05, -1.1, 1.7, "woodlt")
    for i in range(6):
        a.sph(-2.0 + i * 0.45, -1.55, 1.8, 0.11, ("red", "yellow", "green", "coral", "pink", "ochre2")[i], sub=1)
    a.cyl(0.4, -1.55, 1.7, 0.2, 0.17, 0.18, 8, "rattan")
    a.box(-2.45, -1.78, 2.5, 1.0, -1.7, 2.9, "yellow")
    a.box(-2.45, -1.8, 2.5, 1.0, -1.66, 2.54, "red")
    a.box(-2.45, -1.8, 2.86, 1.0, -1.66, 2.9, "red")
    # roof, awning
    gable(a, 5.0, 3.5, 3.0, 1.6, "tile", "tile2", ov=0.6, rstep=0.32)
    gable_tri(a, 2.6, 3.5, 3.02, 1.5, "cream2", 0.5)
    gable_tri(a, -2.6, 3.5, 3.02, 1.5, "cream2", 0.5)
    for sx in (-1, 1):
        a.cyl(sx * 2.62, 0, 3.4, 0.14, 0.14, 0.02, 12, "dark")
        a.cylx(sx * 2.58, 0, 3.55, 0.12, 0.04, 10, "dark")
    n = 10
    for i in range(n):
        x0 = -2.5 + i * 0.5
        col = "red" if i % 2 == 0 else "white"
        a.pbox((x0, -1.85, 3.0), (0.5, 0, 0), (0, -1.2, -0.65), (0, -0.04, -0.07), col)
        a.prism([(x0, 2.35), (x0 + 0.5, 2.35), (x0 + 0.25, 2.12)], -3.07, -3.03, col)
    for sx in (-2.45, 2.45):
        a.beam((sx, -1.7, 2.7), (sx, -3.0, 2.33), 0.05, 0.06, "post")
    for x in (-1.2, 0.4):
        a.beam((x, -1.7, 3.0), (x, -1.7, 2.75), 0.02, 0.02, "dark")
        a.cyl(x, -1.7, 2.5, 0.1, 0.1, 0.25, 8, "yellow", glow=True)
    return a.build()


KAYER = [
    ("kayer_cream", "cream2", "tile", "white"),
    ("kayer_mint", "mint", "zinc", "cream2"),
    ("kayer_sky", "sky", "tile", "white"),
    ("kayer_coral", "coral", "zincdk", "cream2"),
    ("kayer_ochre", "ochre2", "rust", "white"),
]


def kayer(name, wall, roof, trim, w=4.4, d=3.2):
    """A Kampong Ayer water house: tall pilings from below the waterline (z = -1.6) up to a deck at 0.9 m, plank walls, a gable roof and a small front veranda. z = 0 is the water level. Front = -Y."""
    a = Asset(name)
    hx, hy = w / 2 + 0.35, d / 2 + 0.3
    for x in [-hx + 0.15 + i * (2 * hx - 0.3) / 3 for i in range(4)]:
        for y in (-hy - 0.9, -hy + 0.15, hy - 0.15):
            a.cyl(x, y, -1.6, 0.14, 0.12, 2.5, 8, "post", rot=math.pi / 8)
    for y in (-hy - 0.9, -hy + 0.15, hy - 0.15):
        a.box(-hx - 0.05, y - 0.06, 0.15, hx + 0.05, y + 0.06, 0.3, "wood")  # cross bearers
    a.box(-hx, -hy - 1.0, 0.7, hx, hy, 0.9, "wood")
    a.box(-hx - 0.04, -hy - 1.04, 0.86, hx + 0.04, hy + 0.04, 1.0, "plank")
    for x in [-hx + 0.05 + 0.22 * i for i in range(int(2 * hx / 0.22))]:
        a.box(x, -hy - 0.95, 1.0, x + 0.2, hy - 0.05, 1.012, "woodlt" if int(round(x / 0.22)) % 2 else "wood")
    a.box(-w / 2, -d / 2, 1.0, w / 2, d / 2, 3.1, wall)
    a.box(-w / 2 - 0.03, -d / 2 - 0.03, 1.0, w / 2 + 0.03, d / 2 + 0.03, 1.18, trim)
    a.box(-w / 2 - 0.03, -d / 2 - 0.03, 2.95, w / 2 + 0.03, d / 2 + 0.03, 3.1, trim)
    front = (V(0, -d / 2, 0), V(1, 0, 0), V(0, -1, 0))
    back = (V(0, d / 2, 0), V(-1, 0, 0), V(0, 1, 0))
    right = (V(w / 2, 0, 0), V(0, 1, 0), V(1, 0, 0))
    left = (V(-w / 2, 0, 0), V(0, -1, 0), V(-1, 0, 0))
    for F, n in ((front, w), (back, w), (right, d), (left, d)):
        u = -n / 2 + 0.25
        while u < n / 2 - 0.1:
            fb(a, F, u, u + 0.04, 0, 0.025, 1.18, 2.95, "batten" if wall != "coral" else "cream2")
            u += 0.45
    fb(a, front, -0.5 + w * 0.0, 0.5, 0, 0.05, 1.0, 3.05, "dark")
    fb(a, front, -0.45, 0.45, 0.04, 0.08, 1.02, 2.9, "door")
    fb(a, front, -0.38, -0.04, 0.08, 0.11, 1.15, 2.7, "plank")
    fb(a, front, 0.04, 0.38, 0.08, 0.11, 1.15, 2.7, "plank")
    for ux in (-1.5, 1.5):
        window(a, front, ux, 1.65, 1.1, 0.6, shutters=True)
    window(a, right, 0, 1.65, 1.1, 0.6)
    window(a, left, 0, 1.65, 1.1, 0.6)
    # veranda: four posts, a lattice rail, a ladder-step down to the walkway
    for x in (-hx + 0.1, hx - 0.1):
        posts8(a, x, -hy - 0.85, 1.0, 3.1, 0.07)
    lattice(a, -hx + 0.1, -0.5, -hy - 0.85, 1.0, 1.75)
    lattice(a, 0.5, hx - 0.1, -hy - 0.85, 1.0, 1.75)
    for sx in (-1, 1):
        lattice(a, -hy - 0.85, -d / 2, sx * (hx - 0.1), 1.0, 1.75, along="y")
    a.box(-hx, -hy - 1.0, 3.0, hx, -d / 2 + 0.3, 3.12, "post")
    gable(a, w + 0.0, d, 3.1, 1.5, roof, {"tile": "tile2", "zinc": "zincdk", "zincdk": "zinc", "rust": "woodlt"}[roof], ov=0.55, rstep=0.4, ribs=True)
    gable_tri(a, w / 2 + 0.02, d, 3.12, 1.4, trim, 0.5)
    gable_tri(a, -w / 2 - 0.02, d, 3.12, 1.4, trim, 0.5)
    return a.build()


def titi():
    """A plank walkway (titi) segment, 5.6 m long, 1.2 m wide, deck at 0.95 m above the water, railings both sides, two pairs of pilings. Along x."""
    a = Asset("titi")
    for x in (-2.6, 0, 2.6):
        for y in (-0.5, 0.5):
            a.cyl(x, y, -1.6, 0.12, 0.1, 2.5, 8, "post", rot=math.pi / 8)
        a.box(x - 0.08, -0.65, 0.7, x + 0.08, 0.65, 0.85, "wood")
    a.box(-2.8, -0.6, 0.85, 2.8, 0.6, 0.95, "wood")
    for x in [-2.78 + 0.28 * i for i in range(20)]:
        a.box(x, -0.58, 0.95, x + 0.24, 0.58, 0.97, "woodlt" if int(round(x / 0.28)) % 2 else "plank")
    for y in (-0.55, 0.55):
        lattice(a, -2.8, 2.8, y, 0.95, 1.7, along="x", step=0.4)
        for x in (-2.75, 0, 2.75):
            posts8(a, x, y, 0.95, 1.75, 0.045)
    return a.build()

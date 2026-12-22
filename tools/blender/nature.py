# Foliage, each one mesh for THREE.InstancedMesh: a curved coconut palm, banana clusters, a tropical fern and a bush with red hibiscus.
import math

from mathutils import Vector

from lib import Asset, V


def _frond(a, base, ang, length, droop, leaflet, cols, step=11, rib="trunk2", side_w=0.8, lift=0.3):
    """A palm/fern frond: a drooping midrib with leaflet pairs that hang down and out."""
    d = V(math.cos(ang), math.sin(ang), 0)
    sd = V(-math.sin(ang), math.cos(ang), 0)
    P = lambda s: Vector(base) + d * (s * length) + V(0, 0, 1) * (math.sin(s * math.pi * 0.55) * length * lift - droop * s * s * length * 0.4)
    pts = [P(i / step) for i in range(step + 1)]
    for i in range(step):
        a.beam(pts[i], pts[i + 1], 0.045 * (1 - i / step) + 0.015, 0.03, rib)
    for i in range(1, step + 1):
        s = i / step
        lw = leaflet * (1 - s) ** 0.6 + 0.12
        p0, p1 = pts[i - 1], pts[i]
        for sg in (-1, 1):
            out = sd * (sg * lw * side_w) + V(0, 0, -lw * 0.45)
            a.poly([p0, p1, p1 + out + d * 0.12, p0 + out * 0.95], cols[(i + (sg > 0)) % len(cols)], zr=(base[2] - length * 0.6, base[2] + length * 0.5))


def palm():
    """Tall curved coconut palm (pokok kelapa), about 7.5 m: a leaning ringed trunk, eleven drooping fronds, a cluster of coconuts. Base at the origin."""
    a = Asset("palm")
    H, lean, seg = 7.0, 1.8, 12
    C = lambda t: V(lean * t * t, 0, H * t)
    R = lambda t: 0.37 - 0.2 * t if t < 0.12 else 0.22 - 0.07 * t
    rings = []
    for i in range(seg + 1):
        t = i / seg
        c = C(t)
        r = R(t) * (1.18 if i % 2 == 0 and i > 0 else 1.0)
        rings.append([(c.x + r * math.cos(k * math.tau / 8), r * math.sin(k * math.tau / 8), c.z) for k in range(8)])
    for i in range(seg):
        a.loft([rings[i], rings[i + 1]], "trunk" if i % 2 else "trunk2", close_ends=(i == 0), zr=(0, H))
    top = C(1.0)
    for k in range(4):
        t = k * 1.6
        a.sph(top.x + 0.2 * math.cos(t), 0.2 * math.sin(t), top.z - 0.2, 0.17, "coconut", sub=1)
    for k in range(11):
        _frond(a, (top.x, 0, top.z + 0.1), k / 11 * math.tau + 0.2 * (k % 3), 3.4 + 0.5 * (k % 2), 1.6 + 0.4 * ((k * 5) % 3), 0.75, ("frond", "frond2", "frond3"))
    return a.build(bevel=0)


def banana():
    """Banana cluster (pokok pisang): three leaning pseudostems with broad drooping leaves and a bunch of green bananas. About 3.2 m."""
    a = Asset("banana")
    for i, (x, y, h, ang) in enumerate(((0, 0, 2.4, 0.4), (0.7, 0.3, 1.9, 2.0), (-0.5, 0.6, 1.5, 4.0))):
        lean = V(math.cos(ang), math.sin(ang), 0) * 0.25
        top = V(x, y, h) + lean
        a.loft([[(x + 0.17 * math.cos(k * math.tau / 7), y + 0.17 * math.sin(k * math.tau / 7), 0) for k in range(7)], [(top.x + 0.1 * math.cos(k * math.tau / 7), top.y + 0.1 * math.sin(k * math.tau / 7), top.z) for k in range(7)]], "banana", zr=(0, 2.6))
        for j in range(5):
            th = j / 5 * math.tau + i
            d = V(math.cos(th), math.sin(th), 0)
            sd = V(-d.y, d.x, 0)
            Ln = 1.9 - 0.15 * (j % 2)
            rows = []
            for s in [q / 7 for q in range(8)]:
                c = top + d * (s * Ln) + V(0, 0, 1) * (math.sin(s * 2.2) * 0.9 - 0.9 * s * s)
                w = 0.52 * math.sin(math.pi * min(1, s * 1.05 + 0.04)) ** 0.8 + 0.02
                rows.append((c + sd * w - V(0, 0, 0.0), c - V(0, 0, 0.05), c - sd * w))
            for q in range(7):
                for (u0, u1) in ((0, 1), (1, 2)):
                    a.poly([rows[q][u0], rows[q + 1][u0], rows[q + 1][u1], rows[q][u1]], "leaf" if (q + j) % 2 else "leaf2", zr=(0.5, 3.4))
    for i in range(8):
        t = i / 8 * math.tau
        a.sph(0.15 * math.cos(t) + 0.55, 0.15 * math.sin(t) + 0.2, 1.1 - (i % 2) * 0.12, 0.07, "banana", scale=(1, 1, 2.2), sub=1)
    return a.build(bevel=0)


def fern():
    """Tropical fern: nine arching fronds with fine leaflets, about 1.1 m tall."""
    a = Asset("fern")
    for k in range(9):
        _frond(a, (0, 0, 0.12), k / 9 * math.tau, 1.25 - 0.12 * (k % 3), 1.3, 0.2, ("fern", "frond2"), step=6, rib="frond3", side_w=0.7, lift=0.95)
    return a.build(bevel=0)


def bush():
    """Rounded bush with red hibiscus (bunga raya): overlapping smooth lumps and eight five-petal flowers with a yellow stamen. About 1.3 m."""
    a = Asset("bush")
    lumps = ((0, 0, 0.55, 0.55), (0.5, 0.2, 0.45, 0.42), (-0.45, 0.25, 0.45, 0.45), (0.1, -0.5, 0.45, 0.4), (-0.1, 0.45, 0.7, 0.4), (0.3, -0.2, 0.85, 0.38))
    for i, (x, y, z, r) in enumerate(lumps):
        a.sph(x, y, z, r, "bush" if i % 2 else "bush2", sub=2, zr=(0, 1.4))
    for i in range(8):
        th = i * 2.4
        phi = 0.35 + 0.8 * ((i * 37) % 10) / 10
        (cx, cy, cz, cr) = lumps[i % len(lumps)]
        n = V(math.cos(th) * math.cos(phi), math.sin(th) * math.cos(phi), math.sin(phi) + 0.3).normalized()
        c = V(cx, cy, cz) + n * (cr + 0.02)
        t1 = n.cross(V(0, 0, 1)).normalized() if abs(n.z) < 0.95 else V(1, 0, 0)
        t2 = n.cross(t1)
        for p in range(5):
            ang = p / 5 * math.tau
            ang2 = (p + 1) / 5 * math.tau
            m = lambda an, rr: c + (t1 * math.cos(an) + t2 * math.sin(an)) * rr + n * (0.05 * (rr / 0.14))
            a.poly([c + n * 0.01, m(ang - 0.45, 0.13), m(ang, 0.16), m(ang + 0.45, 0.13)], "hib" if p % 2 else "hib2", zr=(0, 1.4))
        a.sph(c.x + n.x * 0.1, c.y + n.y * 0.1, c.z + n.z * 0.1, 0.03, "yellow", sub=0, zr=(0, 1.4))
    return a.build(bevel=0)

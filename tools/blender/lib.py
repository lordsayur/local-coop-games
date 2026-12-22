# Shared builder for the Coin Clash kampong models (run inside Blender: see build_all.py).
# 1 Blender unit = 1 m, +Z up, the FRONT of every model faces -Y (glTF export turns that into +Z, toward the game camera).
# Every model is ONE mesh with two materials: "atlas" (a vertical gradient palette: each colour is an 8 px band that runs dark
# at the bottom to light at the top, a face's UV picks the band and a height inside it) and "glow" (windows and lamps, which the
# game lights up at night). Finish = bevel 0.03, smooth shading, weighted normals.
import bmesh
import bpy
import math
import os
import struct
import zlib
from mathutils import Matrix, Vector

ROOT = "/home/lordsayur/Projects/local-coop-games"
OUT = ROOT + "/apps/web/public/models"
ATLAS_PATH = ROOT + "/tools/blender/palette.png"

PALETTE = {
    # timber and walls
    "post": 0x6B4428, "wood": 0xA8743F, "plank": 0x9A6A3E, "woodlt": 0xC99A5E, "dark": 0x241A14, "door": 0x6A3F22,
    "cream": 0xF0DFB6, "ochre": 0xE0B060, "wall": 0xE9C07A, "batten": 0xC39150, "trim": 0xF6ECD6,
    # roofs
    "tile": 0xB8553A, "tile2": 0xC9694A, "ridge": 0x7E2F20, "zinc": 0x9AA6AC, "zincdk": 0x6E7C84, "rust": 0x9C6B4A,
    "thatch": 0xCFA554,
    # masonry, ground
    "concrete": 0xCFC9BC, "stone": 0x9AA0A6, "sand": 0xDDC58F, "clay": 0xB8643C, "claydk": 0x7C3F25,
    # pastel kampong ayer
    "mint": 0x9ED9B5, "sky": 0x8DC3E3, "coral": 0xF2907A, "ochre2": 0xE8B04C, "cream2": 0xF5E7C4, "teal": 0x2E8B84,
    # paint and cloth
    "red": 0xD8342C, "white": 0xF4F1E8, "blue": 0x2F6FB5, "yellow": 0xF4D03F, "green": 0x4FA84A, "black": 0x1E1E22,
    "chrome": 0xD5D9DE, "tire": 0x24242A, "rope": 0xD8C9A0, "rattan": 0xC98F4C, "rattandk": 0x8F5E2B, "bamboo": 0xD8B77C,
    "hull": 0xD65A44, "hullbl": 0x2F77B8, "keel": 0x5A3A28,
    # plants
    "trunk": 0x8A6A4A, "trunk2": 0x6F523A, "frond": 0x3F9A3A, "frond2": 0x5BB04A, "frond3": 0x2F7A35, "leaf": 0x58B83F,
    "leaf2": 0x7CCB4E, "bush": 0x3D8F3F, "bush2": 0x2F7A35, "fern": 0x4FA23A, "hib": 0xE8203F, "hib2": 0xFF5A6E,
    "banana": 0xB8D44A, "coconut": 0x7A5A2A, "pink": 0xF06AA8,
}
IDX = {k: i for i, k in enumerate(PALETTE)}
BAND, ROWS, COLS = 8, 64, 16
assert len(PALETTE) <= ROWS


def _png(path, w, h, rows_top_first):
    raw = b"".join(b"\x00" + r for r in rows_top_first)

    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def write_atlas():
    """Each colour is a band: dark (x0.74, a touch cooler) at the bottom, light (x1.12, a touch warmer) at the top."""
    rows = []
    for r in range(ROWS * BAND):
        band, k = divmod(r, BAND)  # r counts from the bottom
        t = k / (BAND - 1)
        hexc = list(PALETTE.values())[band] if band < len(PALETTE) else 0xFF00FF
        rgb = [(hexc >> 16) & 255, (hexc >> 8) & 255, hexc & 255]
        lo = [rgb[0] * 0.74, rgb[1] * 0.76, rgb[2] * 0.82]
        hi = [min(255, rgb[0] * 1.12 + 6), min(255, rgb[1] * 1.1 + 4), min(255, rgb[2] * 1.04)]
        px = bytes(int(max(0, min(255, lo[i] + (hi[i] - lo[i]) * t))) for i in range(3))
        rows.append(px * COLS)
    _png(ATLAS_PATH, COLS, ROWS * BAND, rows[::-1])  # PNG rows run top first


_mats = {}


def materials():
    if _mats:
        return _mats["atlas"], _mats["glow"]
    write_atlas()
    img = bpy.data.images.load(ATLAS_PATH, check_existing=False)
    img.colorspace_settings.name = "sRGB"
    m = bpy.data.materials.new("atlas")
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    tex = m.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Linear"
    m.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.82
    g = bpy.data.materials.new("glow")
    g.use_nodes = True
    gb = next(n for n in g.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    gb.inputs["Base Color"].default_value = (1.0, 0.89, 0.63, 1)
    gb.inputs["Emission Color"].default_value = (1.0, 0.72, 0.38, 1)
    gb.inputs["Emission Strength"].default_value = 1.0
    _mats["atlas"], _mats["glow"] = m, g
    return m, g


def V(*a):
    return Vector(a)


class Asset:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.bw = self.bm.edges.layers.float.new("bevel_weight_edge")

    # --- tagging: palette band + height gradient -------------------------------------------------------------------
    def tag(self, faces, col, zr=None, glow=False):
        faces = [f for f in faces if f.is_valid]
        if not faces:
            return
        zs = [v.co.z for f in faces for v in f.verts]
        z0, z1 = zr if zr else (min(zs), max(zs))
        b = IDX[col] * BAND
        vs = {v for f in faces for v in f.verts}
        ext = [max(v.co[i] for v in vs) - min(v.co[i] for v in vs) for i in range(3)]
        bev = 1.0 if sorted(ext)[0] >= 0.09 or (sorted(ext)[1] >= 0.4 and sorted(ext)[0] >= 0.05) else 0.0  # thin ribs, slats and strips stay sharp: they would only add triangles
        for f in faces:
            for e in f.edges:
                e[self.bw] = bev
            f.smooth = True
            f.material_index = 1 if glow else 0
            for l in f.loops:
                t = 0.5 if z1 - z0 < 1e-6 else min(1, max(0, (l.vert.co.z - z0) / (z1 - z0)))
                l[self.uv].uv = (0.5, (b + 1.0 + t * (BAND - 2.0)) / (ROWS * BAND))

    def _new(self, verts_xyz, faces_idx, col, zr=None, glow=False):
        vs = [self.bm.verts.new(p) for p in verts_xyz]
        fs = []
        for fi in faces_idx:
            try:
                fs.append(self.bm.faces.new([vs[i] for i in fi]))
            except ValueError:
                pass
        bmesh.ops.recalc_face_normals(self.bm, faces=fs)
        self.tag(fs, col, zr, glow)
        return fs

    # --- primitives -------------------------------------------------------------------------------------------------
    def pbox(self, o, u, v, w, col, zr=None, glow=False):
        """A parallelepiped from corner `o` along the edge vectors u, v, w."""
        o, u, v, w = map(Vector, (o, u, v, w))
        p = [o, o + u, o + u + v, o + v, o + w, o + u + w, o + u + v + w, o + v + w]
        return self._new([tuple(q) for q in p], [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], col, zr, glow)

    def box(self, x0, y0, z0, x1, y1, z1, col, rz=0.0, about=None, glow=False):
        """Axis aligned box between two corners, optionally turned rz radians about the point `about` (default its centre)."""
        fs = self.pbox((x0, y0, z0), (x1 - x0, 0, 0), (0, y1 - y0, 0), (0, 0, z1 - z0), col, glow=glow)
        if rz:
            c = Vector(about) if about else Vector(((x0 + x1) / 2, (y0 + y1) / 2, 0))
            vs = {v for f in fs for v in f.verts}
            bmesh.ops.rotate(self.bm, verts=list(vs), cent=c, matrix=Matrix.Rotation(rz, 3, "Z"))
        return fs

    def beam(self, p0, p1, a, b, col, up=(0, 0, 1), glow=False):
        """A beam from p0 to p1 with cross section a (sideways) x b (up-ish)."""
        p0, p1 = Vector(p0), Vector(p1)
        d = p1 - p0
        upv = Vector(up)
        if abs(d.normalized().dot(upv.normalized())) > 0.98:
            upv = Vector((1, 0, 0))
        side = d.cross(upv).normalized()
        upn = side.cross(d).normalized()
        return self.pbox(p0 - side * a / 2 - upn * b / 2, d, side * a, upn * b, col, glow=glow)

    def prism(self, pts, y0, y1, col, zr=None):
        """A polygon in the XZ plane (list of (x, z), counter clockwise seen from -Y) extruded from y0 to y1."""
        n = len(pts)
        vs = [(x, y0, z) for x, z in pts] + [(x, y1, z) for x, z in pts]
        fs = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        return self._new(vs, fs, col, zr)

    def cyl(self, x, y, z, r0, r1, h, seg, col, rot=0.0, glow=False, cap=True):
        """A cone/cylinder standing on z (r0 at the base, r1 at the top). rot = turn about Z (radians)."""
        r = bmesh.ops.create_cone(self.bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r0, radius2=r1, depth=h, matrix=Matrix.Translation((x, y, z + h / 2)) @ Matrix.Rotation(rot, 4, "Z"))
        vs = r["verts"]
        fs = list({f for v in vs for f in v.link_faces})
        self.tag(fs, col, glow=glow)
        return fs

    def cylx(self, x, y, z, r, length, seg, col, axis="x", glow=False):
        """A cylinder lying along x (or y), centred on (x, y, z)."""
        m = Matrix.Translation((x, y, z)) @ (Matrix.Rotation(math.pi / 2, 4, "Y") if axis == "x" else Matrix.Rotation(math.pi / 2, 4, "X"))
        r_ = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=length, matrix=m)
        fs = list({f for v in r_["verts"] for f in v.link_faces})
        self.tag(fs, col, glow=glow)
        return fs

    def sph(self, x, y, z, r, col, scale=(1, 1, 1), sub=2, zr=None):
        m = Matrix.Translation((x, y, z)) @ Matrix.Diagonal((r * scale[0], r * scale[1], r * scale[2], 1))
        res = bmesh.ops.create_icosphere(self.bm, subdivisions=sub, radius=1.0, matrix=m)
        fs = list({f for v in res["verts"] for f in v.link_faces})
        self.tag(fs, col, zr)
        return fs

    def torus(self, x, y, z, R, r, col, segs=16, tube=6):
        faces = []
        vs = [[self.bm.verts.new((x + (R + r * math.cos(b)) * math.cos(a), y + (R + r * math.cos(b)) * math.sin(a), z + r * math.sin(b))) for b in [2 * math.pi * j / tube for j in range(tube)]] for a in [2 * math.pi * i / segs for i in range(segs)]]
        for i in range(segs):
            for j in range(tube):
                faces.append(self.bm.faces.new([vs[i][j], vs[(i + 1) % segs][j], vs[(i + 1) % segs][(j + 1) % tube], vs[i][(j + 1) % tube]]))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self.tag(faces, col)
        return faces

    def poly(self, pts, col, zr=None, glow=False):
        """One free face (a leaf, a petal) with the winding as given: the game draws these double sided."""
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        self.tag([f], col, zr, glow)
        return f

    def loft(self, rings, col, close_ends=True, zr=None, glow=False):
        """Faces between consecutive rings (lists of equal length, closed loops of xyz)."""
        vs = [[self.bm.verts.new(p) for p in ring] for ring in rings]
        fs = []
        n = len(rings[0])
        for a, b in zip(vs, vs[1:]):
            for i in range(n):
                fs.append(self.bm.faces.new([a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]]))
        if close_ends:
            fs.append(self.bm.faces.new(vs[0][::-1]))
            fs.append(self.bm.faces.new(vs[-1]))
        bmesh.ops.recalc_face_normals(self.bm, faces=fs)
        self.tag(fs, col, zr, glow)
        return fs

    def frustum(self, cx, cy, z0, w0, d0, z1, w1, d1, col, off=(0, 0)):
        """A rectangular frustum (hip roof, tapered block); the top is shifted by `off`."""
        ring = lambda z, w, d, ox, oy: [(cx + ox - w / 2, cy + oy - d / 2, z), (cx + ox + w / 2, cy + oy - d / 2, z), (cx + ox + w / 2, cy + oy + d / 2, z), (cx + ox - w / 2, cy + oy + d / 2, z)]
        return self.loft([ring(z0, w0, d0, 0, 0), ring(z1, w1, d1, off[0], off[1])], col)

    # --- finish -----------------------------------------------------------------------------------------------------
    def build(self, bevel=0.03, weighted=True):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for p in mesh.polygons:
            p.use_smooth = True
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        a, g = materials()
        mesh.materials.append(a)
        mesh.materials.append(g)
        if bevel:
            m = obj.modifiers.new("Bevel", "BEVEL")
            m.width = bevel
            m.segments = 1
            m.limit_method = "WEIGHT"
            m.edge_weight = "bevel_weight_edge"
        if weighted:
            w = obj.modifiers.new("WeightedNormal", "WEIGHTED_NORMAL")
            w.keep_sharp = True
            w.weight = 50
        return obj


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    for o in list(bpy.data.collections):
        bpy.data.collections.remove(o)


def export(obj, name):
    os.makedirs(OUT, exist_ok=True)
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    loc = obj.location.copy()
    obj.location = (0, 0, 0)
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/{name}.glb", export_format="GLB", use_selection=True, export_apply=True, export_yup=True, export_materials="EXPORT", export_image_format="AUTO", export_cameras=False, export_lights=False)
    obj.location = loc
    return f"{OUT}/{name}.glb"


def stats(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    e = obj.evaluated_get(dg)
    me = e.to_mesh()
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    zs = [v.co.z for v in me.vertices]
    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    e.to_mesh_clear()
    return f"{obj.name}: {tris} tris, size {max(xs)-min(xs):.2f} x {max(ys)-min(ys):.2f} x {max(zs)-min(zs):.2f} m, z {min(zs):.2f}..{max(zs):.2f}"

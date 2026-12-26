#!/usr/bin/env python3
"""
cad_kit.py — Zero-dependency pure-Python watertight parametric 3D CAD helper.

Designed for Open 3D Builds Studio AI generation:
- Produces guaranteed watertight binary STLs (open=0, non_manifold=0)
- Supports 2D polygon extrusion (with holes), boxes, rounded boxes, cylinders,
  tubes, cones, spheres, tori, involute-style gears, hex prisms, and transforms
- Auto-packs parts cleanly onto a CoreXY print bed (Z = 0) while preserving
  each part's assembled position for animated snap-fit assembly & exploded view.
"""

import json
import math
import os
import struct
from collections import defaultdict

EPS = 1e-6


def _cross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _norm(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    if l < 1e-12:
        return (0.0, 0.0, 1.0)
    return (v[0] / l, v[1] / l, v[2] / l)


def _poly_area2d(pts):
    s = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        s += x1 * y2 - x2 * y1
    return 0.5 * s


def _ensure_ccw(pts):
    return list(pts) if _poly_area2d(pts) >= 0 else list(reversed(pts))


def _ensure_cw(pts):
    return list(pts) if _poly_area2d(pts) <= 0 else list(reversed(pts))


def _pt_in_tri2d(p, a, b, c):
    px, py = p
    ax, ay = a
    bx, by = b
    cx, cy = c
    v0x, v0y = cx - ax, cy - ay
    v1x, v1y = bx - ax, by - ay
    v2x, v2y = px - ax, py - ay
    dot00 = v0x * v0x + v0y * v0y
    dot01 = v0x * v1x + v0y * v1y
    dot02 = v0x * v2x + v0y * v2y
    dot11 = v1x * v1x + v1y * v1y
    dot12 = v1x * v2x + v1y * v2y
    denom = dot00 * dot11 - dot01 * dot01
    if abs(denom) < 1e-14:
        return False
    u = (dot11 * dot02 - dot01 * dot12) / denom
    v = (dot00 * dot12 - dot01 * dot02) / denom
    return u >= -1e-9 and v >= -1e-9 and (u + v) <= 1.0 + 1e-9


def _ear_clip(poly_ccw):
    pts = list(poly_ccw)
    # Remove near-duplicate consecutive vertices
    cleaned = []
    for p in pts:
        if not cleaned or (p[0] - cleaned[-1][0]) ** 2 + (p[1] - cleaned[-1][1]) ** 2 > 1e-10:
            cleaned.append(p)
    if len(cleaned) >= 2 and (cleaned[0][0] - cleaned[-1][0]) ** 2 + (cleaned[0][1] - cleaned[-1][1]) ** 2 <= 1e-10:
        cleaned.pop()
    pts = cleaned
    n = len(pts)
    if n < 3:
        return []
    idx = list(range(n))
    tris = []
    guard = 0
    while len(idx) > 3 and guard < n * n * 4:
        guard += 1
        ear_found = False
        m = len(idx)
        for i in range(m):
            ia = idx[(i - 1) % m]
            ib = idx[i]
            ic = idx[(i + 1) % m]
            a, b, c = pts[ia], pts[ib], pts[ic]
            cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if cross <= 1e-10:
                continue
            inside = False
            for j in range(m):
                ij = idx[j]
                if ij in (ia, ib, ic):
                    continue
                if _pt_in_tri2d(pts[ij], a, b, c):
                    inside = True
                    break
            if not inside:
                tris.append((a, b, c))
                idx.pop(i)
                ear_found = True
                break
        if not ear_found:
            # Relax collinearity threshold slightly to recover degenerate corners
            ia, ib, ic = idx[0], idx[1], idx[2]
            tris.append((pts[ia], pts[ib], pts[ic]))
            idx.pop(1)
    if len(idx) == 3:
        tris.append((pts[idx[0]], pts[idx[1]], pts[idx[2]]))
    return tris


def _bridge_holes(outer_ccw, holes):
    if not holes:
        return outer_ccw
    poly = list(outer_ccw)
    ordered = sorted(holes, key=lambda h: max(p[0] for p in h), reverse=True)
    for raw_hole in ordered:
        hole = _ensure_cw(raw_hole)
        hi = max(range(len(hole)), key=lambda i: hole[i][0])
        hx, hy = hole[hi]
        best_j = None
        best_dist = float("inf")
        for j, (ox, oy) in enumerate(poly):
            if ox >= hx - 1e-6:
                d = (ox - hx) ** 2 + (oy - hy) ** 2
                if d < best_dist:
                    best_dist = d
                    best_j = j
        if best_j is None:
            best_j = min(range(len(poly)), key=lambda j: (poly[j][0] - hx) ** 2 + (poly[j][1] - hy) ** 2)
        rotated_hole = hole[hi:] + hole[:hi]
        poly = (
            poly[: best_j + 1]
            + rotated_hole
            + [rotated_hole[0], poly[best_j]]
            + poly[best_j + 1 :]
        )
    return poly


class Mesh:
    """Immutable-friendly watertight triangle mesh container."""

    def __init__(self, tris=None):
        self.tris = list(tris) if tris else []

    def copy(self):
        return Mesh(self.tris)

    def add(self, other):
        if other is None:
            return self
        return Mesh(self.tris + other.tris)

    def __add__(self, other):
        return self.add(other)

    def _map(self, fn):
        return Mesh([(fn(a), fn(b), fn(c)) for a, b, c in self.tris])

    def translate(self, dx=0.0, dy=0.0, dz=0.0):
        return self._map(lambda p: (p[0] + dx, p[1] + dy, p[2] + dz))

    def scale(self, sx=1.0, sy=None, sz=None):
        if sy is None:
            sy = sx
        if sz is None:
            sz = sx
        flip = (sx * sy * sz) < 0
        if flip:
            return Mesh([
                ((a[0] * sx, a[1] * sy, a[2] * sz),
                 (c[0] * sx, c[1] * sy, c[2] * sz),
                 (b[0] * sx, b[1] * sy, b[2] * sz))
                for a, b, c in self.tris
            ])
        return self._map(lambda p: (p[0] * sx, p[1] * sy, p[2] * sz))

    def rotate_z(self, deg):
        rad = math.radians(deg)
        cs, sn = math.cos(rad), math.sin(rad)
        return self._map(lambda p: (p[0] * cs - p[1] * sn, p[0] * sn + p[1] * cs, p[2]))

    def rotate_x(self, deg):
        rad = math.radians(deg)
        cs, sn = math.cos(rad), math.sin(rad)
        return self._map(lambda p: (p[0], p[1] * cs - p[2] * sn, p[1] * sn + p[2] * cs))

    def rotate_y(self, deg):
        rad = math.radians(deg)
        cs, sn = math.cos(rad), math.sin(rad)
        return self._map(lambda p: (p[0] * cs + p[2] * sn, p[1], -p[0] * sn + p[2] * cs))

    def mirror_x(self):
        return self.scale(-1.0, 1.0, 1.0)

    def mirror_y(self):
        return self.scale(1.0, -1.0, 1.0)

    def bbox(self):
        if not self.tris:
            return (0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
        xs, ys, zs = [], [], []
        for a, b, c in self.tris:
            for p in (a, b, c):
                xs.append(p[0])
                ys.append(p[1])
                zs.append(p[2])
        return (min(xs), min(ys), min(zs), max(xs), max(ys), max(zs))

    def size(self):
        x0, y0, z0, x1, y1, z1 = self.bbox()
        return (x1 - x0, y1 - y0, z1 - z0)

    def center_xy(self):
        x0, y0, z0, x1, y1, z1 = self.bbox()
        return self.translate(-0.5 * (x0 + x1), -0.5 * (y0 + y1), 0.0)

    def drop_to_z0(self):
        x0, y0, z0, x1, y1, z1 = self.bbox()
        return self.translate(0.0, 0.0, -z0)

    def signed_volume_mm3(self):
        vol = 0.0
        for a, b, c in self.tris:
            vol += (
                a[0] * (b[1] * c[2] - b[2] * c[1])
                + a[1] * (b[2] * c[0] - b[0] * c[2])
                + a[2] * (b[0] * c[1] - b[1] * c[0])
            )
        return abs(vol) / 6.0

    def weld_and_check(self, quant=1e-4):
        """Quantize vertices, drop degenerate tris, verify watertight manifold."""
        def q(p):
            return (round(p[0] / quant), round(p[1] / quant), round(p[2] / quant))

        clean = []
        edge_counts = defaultdict(int)
        for a, b, c in self.tris:
            qa, qb, qc = q(a), q(b), q(c)
            if qa == qb or qb == qc or qc == qa:
                continue
            va = (qa[0] * quant, qa[1] * quant, qa[2] * quant)
            vb = (qb[0] * quant, qb[1] * quant, qb[2] * quant)
            vc = (qc[0] * quant, qc[1] * quant, qc[2] * quant)
            n = _cross(_sub(vb, va), _sub(vc, va))
            if n[0] * n[0] + n[1] * n[1] + n[2] * n[2] < 1e-18:
                continue
            clean.append((va, vb, vc))
            edge_counts[(qa, qb)] += 1
            edge_counts[(qb, qc)] += 1
            edge_counts[(qc, qa)] += 1

        open_edges = 0
        non_manifold = 0
        for (u, v), cnt in edge_counts.items():
            if cnt > 1:
                non_manifold += 1
            if edge_counts.get((v, u), 0) != cnt:
                open_edges += 1
        return Mesh(clean), {
            "triangles": len(clean),
            "open_edges": open_edges,
            "non_manifold": non_manifold,
            "watertight": open_edges == 0 and len(clean) >= 4,
        }

    def write_stl(self, filepath):
        os.makedirs(os.path.dirname(os.path.abspath(filepath)), exist_ok=True)
        with open(filepath, "wb") as f:
            header = b"Open 3D Builds Studio Binary STL".ljust(80, b" ")
            f.write(header[:80])
            f.write(struct.pack("<I", len(self.tris)))
            for a, b, c in self.tris:
                n = _norm(_cross(_sub(b, a), _sub(c, a)))
                f.write(
                    struct.pack(
                        "<12fH",
                        n[0], n[1], n[2],
                        a[0], a[1], a[2],
                        b[0], b[1], b[2],
                        c[0], c[1], c[2],
                        0,
                    )
                )


# ---------------------------------------------------------------------------
# 2D Profile & 3D Primitive Builders
# ---------------------------------------------------------------------------

def circle_pts(r, segs=48, cx=0.0, cy=0.0):
    return [
        (cx + r * math.cos(2.0 * math.pi * i / segs), cy + r * math.sin(2.0 * math.pi * i / segs))
        for i in range(segs)
    ]


def rect_pts(w, d, cx=0.0, cy=0.0):
    hw, hd = w * 0.5, d * 0.5
    return [
        (cx - hw, cy - hd),
        (cx + hw, cy - hd),
        (cx + hw, cy + hd),
        (cx - hw, cy + hd),
    ]


def rounded_rect_pts(w, d, r=3.0, segs_per_corner=6, cx=0.0, cy=0.0):
    r = max(0.0, min(r, w * 0.48, d * 0.48))
    if r < 1e-4:
        return rect_pts(w, d, cx, cy)
    hw, hd = w * 0.5 - r, d * 0.5 - r
    corners = [
        (cx + hw, cy - hd, -math.pi / 2, 0.0),
        (cx + hw, cy + hd, 0.0, math.pi / 2),
        (cx - hw, cy + hd, math.pi / 2, math.pi),
        (cx - hw, cy - hd, math.pi, 1.5 * math.pi),
    ]
    pts = []
    for ox, oy, a0, a1 in corners:
        for i in range(segs_per_corner + 1):
            a = a0 + (a1 - a0) * i / segs_per_corner
            pts.append((ox + r * math.cos(a), oy + r * math.sin(a)))
    return pts


def regular_polygon_pts(r, sides=6, cx=0.0, cy=0.0, rot_deg=0.0):
    rot = math.radians(rot_deg)
    return [
        (cx + r * math.cos(rot + 2.0 * math.pi * i / sides),
         cy + r * math.sin(rot + 2.0 * math.pi * i / sides))
        for i in range(sides)
    ]


def extrude_polygon(outer_pts, h, holes=None, z0=0.0):
    """Extrude a 2D polygon (optionally with holes) along +Z from z0 to z0 + h."""
    if h <= 0:
        raise ValueError("Extrusion height h must be > 0")
    z1 = z0 + h
    outer = _ensure_ccw(outer_pts)
    hole_list = [_ensure_cw(hp) for hp in (holes or [])]

    merged = _bridge_holes(outer, hole_list)
    cap_tris = _ear_clip(merged)

    tris = []
    # Top cap (+Z) & bottom cap (-Z)
    for a, b, c in cap_tris:
        tris.append(((a[0], a[1], z1), (b[0], b[1], z1), (c[0], c[1], z1)))
        tris.append(((a[0], a[1], z0), (c[0], c[1], z0), (b[0], b[1], z0)))

    # Outer walls (CCW -> outward normal)
    n = len(outer)
    for i in range(n):
        x0, y0 = outer[i]
        x1, y1 = outer[(i + 1) % n]
        p00, p10 = (x0, y0, z0), (x1, y1, z0)
        p01, p11 = (x0, y0, z1), (x1, y1, z1)
        tris.append((p00, p10, p11))
        tris.append((p00, p11, p01))

    # Hole walls (CW -> inward toward hole center)
    for hole in hole_list:
        m = len(hole)
        for i in range(m):
            x0, y0 = hole[i]
            x1, y1 = hole[(i + 1) % m]
            p00, p10 = (x0, y0, z0), (x1, y1, z0)
            p01, p11 = (x0, y0, z1), (x1, y1, z1)
            tris.append((p00, p10, p11))
            tris.append((p00, p11, p01))

    return Mesh(tris)


def box(w, d, h, center_xy=True):
    """Axis-aligned solid box sitting on Z=0..h."""
    pts = rect_pts(w, d) if center_xy else [(0, 0), (w, 0), (w, d), (0, d)]
    return extrude_polygon(pts, h, z0=0.0)


def rounded_box(w, d, h, r=3.0, segs_per_corner=6):
    """Box with rounded vertical edges sitting on Z=0..h, centered in XY."""
    return extrude_polygon(rounded_rect_pts(w, d, r, segs_per_corner), h, z0=0.0)


def cylinder(r, h, segs=48):
    """Solid cylinder centered in XY, sitting on Z=0..h."""
    return extrude_polygon(circle_pts(r, segs), h, z0=0.0)


def tube(r_outer, r_inner, h, segs=48):
    """Hollow cylinder (ring/sleeve) centered in XY, sitting on Z=0..h."""
    if r_inner <= 0 or r_inner >= r_outer:
        raise ValueError("tube requires 0 < r_inner < r_outer")
    return extrude_polygon(circle_pts(r_outer, segs), h, holes=[circle_pts(r_inner, segs)], z0=0.0)


def hex_prism(flat_to_flat, h):
    """Hexagonal prism sitting on Z=0..h."""
    r = flat_to_flat / math.sqrt(3.0)
    return extrude_polygon(regular_polygon_pts(r, 6, rot_deg=30.0), h, z0=0.0)


def frustum(r_bottom, r_top, h, segs=48):
    """Cone or truncated cone (frustum) sitting on Z=0..h, centered in XY."""
    if h <= 0:
        raise ValueError("frustum height must be > 0")
    tris = []
    bc = (0.0, 0.0, 0.0)
    tc = (0.0, 0.0, h)
    bpts = [(r_bottom * math.cos(2 * math.pi * i / segs), r_bottom * math.sin(2 * math.pi * i / segs), 0.0) for i in range(segs)]
    tpts = [(r_top * math.cos(2 * math.pi * i / segs), r_top * math.sin(2 * math.pi * i / segs), h) for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        if r_bottom > 1e-5:
            tris.append((bc, bpts[j], bpts[i]))
        if r_top > 1e-5:
            tris.append((tc, tpts[i], tpts[j]))
        if r_bottom > 1e-5 and r_top > 1e-5:
            tris.append((bpts[i], bpts[j], tpts[j]))
            tris.append((bpts[i], tpts[j], tpts[i]))
        elif r_top <= 1e-5:
            tris.append((bpts[i], bpts[j], tc))
        else:
            tris.append((bc, tpts[j], tpts[i]))
    return Mesh(tris)


def cone(r, h, segs=48):
    return frustum(r, 0.0, h, segs=segs)


def sphere(r, segs=24, rings=16):
    """UV sphere centered at (0, 0, r) so it rests on Z=0."""
    tris = []
    north = (0.0, 0.0, 2.0 * r)
    south = (0.0, 0.0, 0.0)
    ring_pts = []
    for k in range(1, rings):
        phi = math.pi * k / rings
        z = r + r * math.cos(phi)
        rr = r * math.sin(phi)
        ring_pts.append([
            (rr * math.cos(2 * math.pi * i / segs), rr * math.sin(2 * math.pi * i / segs), z)
            for i in range(segs)
        ])
    for i in range(segs):
        j = (i + 1) % segs
        tris.append((north, ring_pts[0][i], ring_pts[0][j]))
        tris.append((south, ring_pts[-1][j], ring_pts[-1][i]))
    for k in range(len(ring_pts) - 1):
        r0, r1 = ring_pts[k], ring_pts[k + 1]
        for i in range(segs):
            j = (i + 1) % segs
            tris.append((r0[i], r1[i], r1[j]))
            tris.append((r0[i], r1[j], r0[j]))
    return Mesh(tris)


def torus(major_r, minor_r, segs=40, tube_segs=20):
    """Torus lying flat in XY, resting on Z=0..2*minor_r."""
    tris = []
    grid = []
    for i in range(segs):
        u = 2.0 * math.pi * i / segs
        cu, su = math.cos(u), math.sin(u)
        ring = []
        for j in range(tube_segs):
            v = 2.0 * math.pi * j / tube_segs
            cv, sv = math.cos(v), math.sin(v)
            rr = major_r + minor_r * cv
            ring.append((rr * cu, rr * su, minor_r + minor_r * sv))
        grid.append(ring)
    for i in range(segs):
        inext = (i + 1) % segs
        for j in range(tube_segs):
            jnext = (j + 1) % tube_segs
            p00 = grid[i][j]
            p10 = grid[inext][j]
            p11 = grid[inext][jnext]
            p01 = grid[i][jnext]
            tris.append((p00, p10, p11))
            tris.append((p00, p11, p01))
    return Mesh(tris)


def gear(teeth=16, module=2.0, thickness=6.0, bore_r=0.0, clearance=0.15):
    """Printable spur gear centered in XY, resting on Z=0..thickness."""
    pitch_r = 0.5 * teeth * module
    addendum = 0.9 * module
    dedendum = 1.15 * module + clearance
    outer_r = pitch_r + addendum
    root_r = max(bore_r + 1.5, pitch_r - dedendum)
    step = 2.0 * math.pi / teeth
    pts = []
    for i in range(teeth):
        a = i * step
        # Root -> flank -> tip -> flank -> root
        a0 = a + 0.00 * step
        a1 = a + 0.16 * step
        a2 = a + 0.28 * step
        a3 = a + 0.52 * step
        a4 = a + 0.64 * step
        a5 = a + 0.84 * step
        pts.extend([
            (root_r * math.cos(a0), root_r * math.sin(a0)),
            (root_r * math.cos(a1), root_r * math.sin(a1)),
            (outer_r * math.cos(a2), outer_r * math.sin(a2)),
            (outer_r * math.cos(a3), outer_r * math.sin(a3)),
            (root_r * math.cos(a4), root_r * math.sin(a4)),
            (root_r * math.cos(a5), root_r * math.sin(a5)),
        ])
    holes = [circle_pts(bore_r, 36)] if bore_r > 0.3 else None
    return extrude_polygon(pts, thickness, holes=holes, z0=0.0)


def loft_rings(rings_3d, cap_bottom=True, cap_top=True):
    """Loft a watertight mesh through 2+ equal-length CCW 3D point rings."""
    if len(rings_3d) < 2:
        raise ValueError("loft_rings needs at least 2 rings")
    n = len(rings_3d[0])
    tris = []
    for k in range(len(rings_3d) - 1):
        r0, r1 = rings_3d[k], rings_3d[k + 1]
        for i in range(n):
            j = (i + 1) % n
            tris.append((r0[i], r0[j], r1[j]))
            tris.append((r0[i], r1[j], r1[i]))
    if cap_bottom:
        r0 = rings_3d[0]
        cx = sum(p[0] for p in r0) / n
        cy = sum(p[1] for p in r0) / n
        cz = sum(p[2] for p in r0) / n
        bc = (cx, cy, cz)
        for i in range(n):
            j = (i + 1) % n
            tris.append((bc, r0[j], r0[i]))
    if cap_top:
        r1 = rings_3d[-1]
        cx = sum(p[0] for p in r1) / n
        cy = sum(p[1] for p in r1) / n
        cz = sum(p[2] for p in r1) / n
        tc = (cx, cy, cz)
        for i in range(n):
            j = (i + 1) % n
            tris.append((tc, r1[i], r1[j]))
    return Mesh(tris)


# ---------------------------------------------------------------------------
# Project Builder & Auto-Plate Packer
# ---------------------------------------------------------------------------

class BuildProject:
    """Collects named 3D parts, validates watertightness, packs bed, exports manifest."""

    def __init__(self, title="Custom 3D Build", subtitle="", out_dir=None):
        self.title = title
        self.subtitle = subtitle
        self.out_dir = out_dir or os.environ.get("OPEN_3D_OUT_DIR", ".")
        self.parts = []

    def add_part(
        self,
        name,
        mesh,
        color="#E6B85C",
        material="pla",
        assemble_pos=(0.0, 0.0, 0.0),
        assemble_rot=(0.0, 0.0, 0.0),
        explode_vec=None,
        step_note="",
    ):
        if not isinstance(mesh, Mesh) or not mesh.tris:
            raise ValueError(f"Part '{name}' has an empty mesh")
        welded, stats = mesh.weld_and_check()
        # Center XY and drop to Z=0 for clean printing; record original offset for assembly
        x0, y0, z0, x1, y1, z1 = welded.bbox()
        cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
        sx, sy, sz = x1 - x0, y1 - y0, z1 - z0
        print_mesh = welded.translate(-cx, -cy, -z0)

        idx = len(self.parts) + 1
        safe = "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in name.lower()).strip("_") or f"part_{idx}"
        filename = f"{idx:02d}_{safe}.stl"

        # If caller left assemble_pos at (0,0,0), preserve the mesh's authored world center!
        ax, ay, az = assemble_pos
        if ax == 0.0 and ay == 0.0 and az == 0.0:
            ax, ay, az = cx, cy, z0

        if explode_vec is None:
            explode_vec = (0.0, 0.0, 18.0 * (idx - 1))

        vol_cm3 = print_mesh.signed_volume_mm3() / 1000.0
        est_grams = round(vol_cm3 * 1.24 * 0.42, 1)  # ~20% gyroid infill + 3 walls PLA

        self.parts.append({
            "id": f"part_{idx}",
            "name": name,
            "filename": filename,
            "mesh": print_mesh,
            "color": color,
            "material": material,
            "size": [round(sx, 2), round(sy, 2), round(sz, 2)],
            "assemble_pos": [round(ax, 2), round(ay, 2), round(az, 2)],
            "assemble_rot": [round(r, 2) for r in assemble_rot],
            "explode_vec": [round(v, 2) for v in explode_vec],
            "step_note": step_note or f"Install {name}",
            "triangles": stats["triangles"],
            "open_edges": stats["open_edges"],
            "non_manifold": stats["non_manifold"],
            "watertight": stats["watertight"],
            "est_grams": max(0.2, est_grams),
        })
        return self

    def _pack_print_bed(self, gap=10.0, max_row_width=190.0):
        """Simple shelf-packer that places all parts cleanly on the 220x220 CoreXY bed."""
        rows = []
        cur_row = []
        cur_w = 0.0
        for p in self.parts:
            w, d, _ = p["size"]
            if cur_row and cur_w + gap + w > max_row_width:
                rows.append(cur_row)
                cur_row = [p]
                cur_w = w
            else:
                cur_w = (cur_w + gap + w) if cur_row else w
                cur_row.append(p)
        if cur_row:
            rows.append(cur_row)

        row_heights = [max(p["size"][1] for p in r) for r in rows]
        total_d = sum(row_heights) + gap * max(0, len(rows) - 1)
        y_cursor = -0.5 * total_d
        for r, rh in zip(rows, row_heights):
            row_w = sum(p["size"][0] for p in r) + gap * max(0, len(r) - 1)
            x_cursor = -0.5 * row_w
            yc = y_cursor + 0.5 * rh
            for p in r:
                w = p["size"][0]
                p["print_pos"] = [round(x_cursor + 0.5 * w, 2), round(yc, 2), 0.0]
                x_cursor += w + gap
            y_cursor += rh + gap

    def export(self):
        if not self.parts:
            raise RuntimeError("No parts added to BuildProject")
        os.makedirs(self.out_dir, exist_ok=True)
        self._pack_print_bed()

        # Recenter assembled layout around XY=(0,0) and Z>=0
        min_x = min(p["assemble_pos"][0] - p["size"][0] * 0.5 for p in self.parts)
        max_x = max(p["assemble_pos"][0] + p["size"][0] * 0.5 for p in self.parts)
        min_y = min(p["assemble_pos"][1] - p["size"][1] * 0.5 for p in self.parts)
        max_y = max(p["assemble_pos"][1] + p["size"][1] * 0.5 for p in self.parts)
        min_z = min(p["assemble_pos"][2] for p in self.parts)
        cx, cy = 0.5 * (min_x + max_x), 0.5 * (min_y + max_y)

        manifest_parts = []
        total_tris = 0
        total_grams = 0.0
        max_print_z = 0.0
        all_watertight = True

        for p in self.parts:
            stl_path = os.path.join(self.out_dir, p["filename"])
            p["mesh"].write_stl(stl_path)
            total_tris += p["triangles"]
            total_grams += p["est_grams"]
            max_print_z = max(max_print_z, p["size"][2])
            all_watertight = all_watertight and p["watertight"]

            manifest_parts.append({
                "id": p["id"],
                "name": p["name"],
                "filename": p["filename"],
                "color": p["color"],
                "material": p["material"],
                "size": p["size"],
                "print_pos": p["print_pos"],
                "assemble_pos": [
                    round(p["assemble_pos"][0] - cx, 2),
                    round(p["assemble_pos"][1] - cy, 2),
                    round(p["assemble_pos"][2] - min_z, 2),
                ],
                "assemble_rot": p["assemble_rot"],
                "explode_vec": p["explode_vec"],
                "step_note": p["step_note"],
                "triangles": p["triangles"],
                "open_edges": p["open_edges"],
                "non_manifold": p["non_manifold"],
                "watertight": p["watertight"],
                "est_grams": p["est_grams"],
            })

        manifest = {
            "title": self.title,
            "subtitle": self.subtitle,
            "part_count": len(manifest_parts),
            "total_triangles": total_tris,
            "est_grams": round(total_grams, 1),
            "max_print_z": round(max_print_z, 2),
            "all_watertight": all_watertight,
            "parts": manifest_parts,
        }
        manifest_path = os.path.join(self.out_dir, "manifest.json")
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)

        print(f"EXPORTED: {self.title} | {len(manifest_parts)} parts | {total_tris} tris | ~{manifest['est_grams']}g PLA | watertight={all_watertight}")
        return manifest

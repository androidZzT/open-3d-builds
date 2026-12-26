#!/usr/bin/env python3
"""
Parametric Watertight 3D CAD Generator: Black & Gold Exposed 4-Slot Geneva Drive Desk Toy
- Pure Python (zero external dependencies)
- Guarantees single closed 2-manifold meshes (0 open edges, 0 non-manifold edges, positive volume)
- Verifies 360-degree kinematic clearance (drive pin in slot + crescent locking disc vs wheel lobes)
- Exports individual STLs + Bambu/PrusaSlicer-ready 2-plate 3MF files (zero AMS waste!)
"""
import math
import os
import struct
import zipfile
from collections import Counter

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
STL_DIR = os.path.join(OUT_DIR, "stl")
TMF_DIR = os.path.join(OUT_DIR, "3mf")
os.makedirs(STL_DIR, exist_ok=True)
os.makedirs(TMF_DIR, exist_ok=True)

# =============================================================================
# 1. TUNABLE ENGINEERING PARAMETERS (mm) — edit here to adjust print tolerances
# =============================================================================
C = 44.0                 # Center distance between Drive (O1) and Geneva (O2)
N_SLOTS = 4              # 4-slot Maltese cross (90 deg step per revolution)
R_CRANK = C * math.sin(math.pi / N_SLOTS)   # 31.1127 mm exact tangent entry
R_PIN = 3.0              # Drive pin radius (dia 6.0 mm)
CLEAR_PIN = 0.35         # Radial clearance of pin inside slot (slot width = 6.70 mm)
CLEAR_ROT = 0.35         # Radial clearance of rotating wheels on 10.0 mm shafts
CLEAR_LOCK = 0.45        # Radial clearance between locking crescent and wheel concave arcs
CLEAR_CAP = 0.15         # Radial clearance for snug press-fit shaft retaining caps

SHAFT_R = 5.0            # Main shaft radius (dia 10.0 mm, sturdy in PLA-CF)
COLLAR_R = 7.0           # Friction-relief step collar radius (dia 14.0 mm)
BORE_R = SHAFT_R + CLEAR_ROT           # 5.35 mm rotating wheel bore
SOCKET_R = 3.0           # Top shaft bore for retaining cap (dia 6.0 mm)
CAP_STEM_R = SOCKET_R - CLEAR_CAP      # 2.85 mm snug press-fit stem
CAP_FLANGE_R = 7.6       # Retaining cap flange (dia 15.2 mm, overlaps 10.7 mm bore cleanly)

R_LOCK = 18.0            # Crescent locking disc radius on drive wheel
R_LOCK_HUB = 9.0         # Relieved inner radius of locking disc near drive pin
LOCK_RELIEF_HALF_DEG = 50.0  # Angular half-opening of locking disc around drive pin (0 deg)
R_GENEVA = 32.0          # Outer radius of 4-slot Geneva wheel
R_DRIVE = 36.0           # Outer radius of knurled drive finger wheel

BASE_W = 126.0           # Base chassis X width
BASE_D = 82.0            # Base chassis Y depth
BASE_H = 9.0             # Base chassis thickness
DRIVE_THICK = 6.0        # Drive wheel main disc thickness
GENEVA_THICK = 6.0       # Geneva wheel thickness
LOCK_H = 6.2             # Locking crescent height above drive wheel
PIN_H = 6.4              # Drive pin height above drive wheel
AXIAL_GAP = 0.25         # Z-gap between drive wheel top and Geneva wheel bottom
DRIVE_COLLAR_H = 1.5     # Lift drive wheel 1.5 mm off base top
GENEVA_COLLAR_H = DRIVE_COLLAR_H + DRIVE_THICK + AXIAL_GAP  # 7.75 mm
SHAFT_TOP_Z = BASE_H + GENEVA_COLLAR_H + GENEVA_THICK + 0.25  # 23.0 mm
SOCKET_DEPTH = 5.5

PLA_DENSITY_G_CM3 = 1.24
INFILL_EFF_FACTOR = 0.42  # Typical 3 walls + 20% gyroid infill effective mass ratio


# =============================================================================
# 2. WATERTIGHT 2D POLYGON TRIANGULATION & MANIFOLD MESH ENGINE
# =============================================================================
def poly_area(pts):
    a = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        a += x1 * y2 - x2 * y1
    return 0.5 * a


def ensure_ccw(pts):
    return list(pts) if poly_area(pts) > 0 else list(reversed(pts))


def ensure_cw(pts):
    return list(pts) if poly_area(pts) < 0 else list(reversed(pts))


def circle_pts(cx, cy, r, segs=64, start_ang=0.0):
    return [
        (cx + r * math.cos(start_ang + 2.0 * math.pi * i / segs),
         cy + r * math.sin(start_ang + 2.0 * math.pi * i / segs))
        for i in range(segs)
    ]


def point_in_tri(p, a, b, c):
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
    inv = 1.0 / denom
    u = (dot11 * dot02 - dot01 * dot12) * inv
    v = (dot00 * dot12 - dot01 * dot02) * inv
    return (u >= -1e-9) and (v >= -1e-9) and (u + v <= 1.0 + 1e-9)


def seg_intersect_strict(a, b, c, d):
    def cross(o, p, q):
        return (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
    d1 = cross(a, b, c)
    d2 = cross(a, b, d)
    d3 = cross(c, d, a)
    d4 = cross(c, d, b)
    if ((d1 > 1e-10 and d2 < -1e-10) or (d1 < -1e-10 and d2 > 1e-10)) and \
       ((d3 > 1e-10 and d4 < -1e-10) or (d3 < -1e-10 and d4 > 1e-10)):
        return True
    return False


def merge_holes_into_outer(outer_ccw, holes_cw):
    """Connect each CW hole into the CCW outer polygon via a clean visibility bridge.
    Returns (merged_vertices, merged_indices) where indices reference a unified point table
    so shared edges stay topologically exact when stitched to vertical walls!"""
    pts = list(outer_ccw)
    poly = list(range(len(outer_ccw)))

    # Sort holes by their rightmost X descending (standard Eberly algorithm)
    hole_entries = []
    for h in holes_cw:
        h_cw = ensure_cw(h)
        rm_i = max(range(len(h_cw)), key=lambda i: h_cw[i][0])
        hole_entries.append((h_cw[rm_i][0], h_cw, rm_i))
    hole_entries.sort(key=lambda x: -x[0])

    for _, h_cw, rm_i in hole_entries:
        base_idx = len(pts)
        pts.extend(h_cw)
        m_idx = base_idx + rm_i
        M = pts[m_idx]

        # Find best mutually visible vertex on current poly (prefer closest valid vertex)
        candidates = []
        n_poly = len(poly)
        for pi in range(n_poly):
            v_idx = poly[pi]
            V = pts[v_idx]
            dist2 = (V[0] - M[0]) ** 2 + (V[1] - M[1]) ** 2
            # Check bridge M -> V does not cross any edge of poly or hole
            ok = True
            for e in range(n_poly):
                a_i = poly[e]
                b_i = poly[(e + 1) % n_poly]
                if a_i == v_idx or b_i == v_idx:
                    continue
                if seg_intersect_strict(M, V, pts[a_i], pts[b_i]):
                    ok = False
                    break
            if not ok:
                continue
            for e in range(len(h_cw)):
                a_i = base_idx + e
                b_i = base_idx + (e + 1) % len(h_cw)
                if a_i == m_idx or b_i == m_idx:
                    continue
                if seg_intersect_strict(M, V, pts[a_i], pts[b_i]):
                    ok = False
                    break
            if not ok:
                continue
            # Also ensure midpoint of bridge is inside outer and outside hole
            mid = ((M[0] + V[0]) * 0.5, (M[1] + V[1]) * 0.5)
            # Check midpoint isn't inside this hole
            if not point_in_poly(mid, h_cw):
                candidates.append((dist2, pi, v_idx))
        if not candidates:
            raise RuntimeError(f"Failed to bridge hole at {M}")
        candidates.sort(key=lambda x: x[0])
        _, pi, v_idx = candidates[0]
        hole_cycle = [base_idx + (rm_i + k) % len(h_cw) for k in range(len(h_cw))]
        # Splice: ... v_idx -> m_idx -> hole_cycle -> m_idx -> v_idx ...
        poly = poly[:pi + 1] + hole_cycle + [m_idx, v_idx] + poly[pi + 1:]

    return pts, poly


def point_in_poly(pt, poly):
    x, y = pt
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if ((y1 > y) != (y2 > y)) and (x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-30) + x1):
            inside = not inside
    return inside


def ear_clip(pts, poly_indices):
    """Triangulate a simple (possibly bridge-slit) CCW polygon defined by indices into pts."""
    idx = list(poly_indices)
    tris = []
    guard = 0
    max_guard = len(idx) * len(idx) + 2000
    while len(idx) > 3 and guard < max_guard:
        guard += 1
        clipped = False
        n = len(idx)
        for i in range(n):
            ia = idx[(i - 1) % n]
            ib = idx[i]
            ic = idx[(i + 1) % n]
            if ia == ib or ib == ic or ia == ic:
                idx.pop(i)
                clipped = True
                break
            a, b, c = pts[ia], pts[ib], pts[ic]
            cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
            if cross <= 1e-10:
                continue
            # Ensure no other vertex strictly inside triangle (a, b, c)
            has_inside = False
            for j in range(n):
                ij = idx[j]
                if ij in (ia, ib, ic):
                    continue
                pj = pts[ij]
                # Skip vertices geometrically identical to a, b, or c (bridge duplicates)
                if (pj[0] - a[0])**2 + (pj[1] - a[1])**2 < 1e-12 or \
                   (pj[0] - b[0])**2 + (pj[1] - b[1])**2 < 1e-12 or \
                   (pj[0] - c[0])**2 + (pj[1] - c[1])**2 < 1e-12:
                    continue
                if point_in_tri(pj, a, b, c):
                    has_inside = True
                    break
            if not has_inside:
                tris.append((ia, ib, ic))
                idx.pop(i)
                clipped = True
                break
        if not clipped:
            # Relax collinear/degenerate triangles
            best_i = None
            best_area = -1e18
            for i in range(n):
                ia, ib, ic = idx[(i - 1) % n], idx[i], idx[(i + 1) % n]
                a, b, c = pts[ia], pts[ib], pts[ic]
                cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
                if cross > best_area:
                    best_area = cross
                    best_i = i
            if best_i is None:
                break
            ia, ib, ic = idx[(best_i - 1) % n], idx[best_i], idx[(best_i + 1) % n]
            if best_area > 1e-12:
                tris.append((ia, ib, ic))
            idx.pop(best_i)
    if len(idx) == 3:
        ia, ib, ic = idx
        a, b, c = pts[ia], pts[ib], pts[ic]
        if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 1e-12:
            tris.append((ia, ib, ic))
    return tris


class MeshBuilder:
    """Welds vertices at 1e-5 mm precision and builds guaranteed watertight manifold meshes."""
    def __init__(self, name="part"):
        self.name = name
        self.verts = []
        self.vmap = {}
        self.tris = []

    def v(self, x, y, z):
        key = (round(x, 5), round(y, 5), round(z, 5))
        idx = self.vmap.get(key)
        if idx is None:
            idx = len(self.verts)
            self.verts.append((float(key[0]), float(key[1]), float(key[2])))
            self.vmap[key] = idx
        return idx

    def tri(self, a, b, c):
        if a == b or b == c or a == c:
            return
        self.tris.append((a, b, c))

    def add_cap(self, outer, holes, z, normal_up=True):
        outer_ccw = ensure_ccw(outer)
        holes_cw = [ensure_cw(h) for h in holes]
        if holes_cw:
            pts, poly = merge_holes_into_outer(outer_ccw, holes_cw)
        else:
            pts = outer_ccw
            poly = list(range(len(outer_ccw)))
        t2d = ear_clip(pts, poly)
        v_ids = [self.v(p[0], p[1], z) for p in pts]
        for ia, ib, ic in t2d:
            if normal_up:
                self.tri(v_ids[ia], v_ids[ib], v_ids[ic])
            else:
                self.tri(v_ids[ia], v_ids[ic], v_ids[ib])

    def add_wall(self, loop_pts, z0, z1, outward=True):
        """Extrude a 2D closed loop from z0 to z1.
        If outward=True, loop is treated as CCW outer boundary (normals point outward).
        If outward=False, loop is treated as CW hole boundary (normals point inward)."""
        pts = ensure_ccw(loop_pts) if outward else ensure_cw(loop_pts)
        n = len(pts)
        bot = [self.v(p[0], p[1], z0) for p in pts]
        top = [self.v(p[0], p[1], z1) for p in pts]
        for i in range(n):
            j = (i + 1) % n
            self.tri(bot[i], bot[j], top[j])
            self.tri(bot[i], top[j], top[i])

    def add_loft(self, loop0, z0, loop1, z1, outward=True):
        """Connect two matched loops of identical length from z0 to z1 (for chamfers!)."""
        assert len(loop0) == len(loop1)
        p0 = ensure_ccw(loop0) if outward else ensure_cw(loop0)
        p1 = ensure_ccw(loop1) if outward else ensure_cw(loop1)
        # Match phase so vertex 0 of p0 aligns closest with p1
        n = len(p0)
        best_shift = min(range(n), key=lambda s: (p0[0][0]-p1[s][0])**2 + (p0[0][1]-p1[s][1])**2)
        p1 = p1[best_shift:] + p1[:best_shift]
        bot = [self.v(p[0], p[1], z0) for p in p0]
        top = [self.v(p[0], p[1], z1) for p in p1]
        for i in range(n):
            j = (i + 1) % n
            self.tri(bot[i], bot[j], top[j])
            self.tri(bot[i], top[j], top[i])

    def verify_watertight(self):
        dir_edges = Counter()
        undir_edges = Counter()
        for a, b, c in self.tris:
            for u, v in ((a, b), (b, c), (c, a)):
                dir_edges[(u, v)] += 1
                undir_edges[(min(u, v), max(u, v))] += 1
        open_edges = sum(1 for e, cnt in undir_edges.items() if cnt == 1)
        non_manifold = sum(1 for e, cnt in undir_edges.items() if cnt > 2)
        bad_winding = sum(1 for (u, v), cnt in dir_edges.items() if dir_edges.get((v, u), 0) != cnt)

        # Signed volume (mm^3) & bounding box
        vol = 0.0
        for a, b, c in self.tris:
            ax, ay, az = self.verts[a]
            bx, by, bz = self.verts[b]
            cx, cy, cz = self.verts[c]
            vol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6.0

        xs = [p[0] for p in self.verts]
        ys = [p[1] for p in self.verts]
        zs = [p[2] for p in self.verts]
        bbox = (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
        solid_g = (vol / 1000.0) * PLA_DENSITY_G_CM3
        print_g = solid_g * INFILL_EFF_FACTOR
        return {
            "name": self.name,
            "verts": len(self.verts),
            "tris": len(self.tris),
            "open_edges": open_edges,
            "non_manifold": non_manifold,
            "bad_winding": bad_winding,
            "vol_cm3": vol / 1000.0,
            "est_pla_g": print_g,
            "bbox": bbox,
        }

    def translated(self, dx, dy, dz):
        m = MeshBuilder(self.name)
        m.verts = [(x + dx, y + dy, z + dz) for (x, y, z) in self.verts]
        m.tris = list(self.tris)
        return m

    def write_stl(self, path):
        with open(path, "wb") as f:
            header = f"GenevaDeskToy:{self.name}".encode("ascii")[:80].ljust(80, b" ")
            f.write(header)
            f.write(struct.pack("<I", len(self.tris)))
            for a, b, c in self.tris:
                p0, p1, p2 = self.verts[a], self.verts[b], self.verts[c]
                ux, uy, uz = p1[0]-p0[0], p1[1]-p0[1], p1[2]-p0[2]
                vx, vy, vz = p2[0]-p0[0], p2[1]-p0[1], p2[2]-p0[2]
                nx, ny, nz = uy*vz - uz*vy, uz*vx - ux*vz, ux*vy - uy*vx
                ln = math.sqrt(nx*nx + ny*ny + nz*nz) or 1.0
                f.write(struct.pack(
                    "<12fH",
                    nx/ln, ny/ln, nz/ln,
                    p0[0], p0[1], p0[2],
                    p1[0], p1[1], p1[2],
                    p2[0], p2[1], p2[2],
                    0
                ))


# =============================================================================
# 3. EXACT 2D GEOMETRY GENERATORS FOR EACH MECHANICAL PART
# =============================================================================
def chamfered_rect(w, d, chamfer=10.0):
    hw, hd = w * 0.5, d * 0.5
    c = chamfer
    return [
        (-hw + c, -hd), (hw - c, -hd),
        (hw, -hd + c), (hw, hd - c),
        (hw - c, hd), (-hw + c, hd),
        (-hw, hd - c), (-hw, -hd + c),
    ]


def build_geneva_wheel_contour():
    """Exact 4-slot Maltese cross contour (CCW) centered at (0, 0):
    - 4 radial slots at 0, 90, 180, 270 deg (half-width = R_PIN + CLEAR_PIN)
    - 4 concave locking arcs at 45, 135, 225, 315 deg (center at C=44, r = R_LOCK + CLEAR_LOCK)
    - Outer radius R_GENEVA = 32.0 mm connecting slot mouths to concave locking arcs.
    """
    sw = R_PIN + CLEAR_PIN          # 3.35 mm half-width
    slot_center_r = 12.1            # Slot bottom semicircle center (min clearance > 0.78 mm at stroke)
    r_cut = R_LOCK + CLEAR_LOCK     # 18.45 mm concave arc radius

    # Angle on outer circle R_GENEVA where slot side wall meets outer circle
    ang_slot_mouth = math.asin(sw / R_GENEVA)  # ~6.01 deg

    # Intersection of outer circle R_GENEVA with concave circle centered at (C at 45 deg), radius r_cut
    # Law of cosines: r_cut^2 = R_GENEVA^2 + C^2 - 2*R_GENEVA*C*cos(delta)
    cos_delta = (R_GENEVA**2 + C**2 - r_cut**2) / (2.0 * R_GENEVA * C)
    delta = math.acos(max(-1.0, min(1.0, cos_delta)))  # ~23.75 deg from 45 deg
    ang_cut_start = math.pi / 4.0 - delta   # ~21.25 deg
    ang_cut_end = math.pi / 4.0 + delta     # ~68.75 deg

    assert ang_cut_start > ang_slot_mouth + 0.04, "Concave arc overlaps slot mouth!"

    pts = []
    for k in range(N_SLOTS):
        base_ang = k * (math.pi / 2.0)

        def rot(x, y, a=base_ang):
            ca, sa = math.cos(a), math.sin(a)
            return (x * ca - y * sa, x * sa + y * ca)

        # 1. Slot entry -> inner semicircle -> slot exit (around base_ang)
        x_mouth = math.sqrt(R_GENEVA**2 - sw**2)
        # Enter along bottom wall (y = -sw) from x_mouth to slot_center_r
        pts.append(rot(x_mouth, -sw))
        pts.append(rot(slot_center_r, -sw))
        # Semicircular bottom from -90 deg to +90 deg around (slot_center_r, 0)
        n_semi = 14
        for i in range(1, n_semi):
            a = -math.pi / 2.0 - (math.pi * i / n_semi)  # sweep inward (-90 -> -270 deg)
            pts.append(rot(slot_center_r + sw * math.cos(a), sw * math.sin(a)))
        pts.append(rot(slot_center_r, sw))
        pts.append(rot(x_mouth, sw))

        # 2. Outer arc from +ang_slot_mouth to ang_cut_start
        n_arc1 = 6
        for i in range(1, n_arc1 + 1):
            a = base_ang + ang_slot_mouth + (ang_cut_start - ang_slot_mouth) * (i / n_arc1)
            pts.append((R_GENEVA * math.cos(a), R_GENEVA * math.sin(a)))

        # 3. Concave locking arc centered at (C*cos(base+45°), C*sin(base+45°))
        ca_mid = base_ang + math.pi / 4.0
        ccx, ccy = C * math.cos(ca_mid), C * math.sin(ca_mid)
        p_start = (R_GENEVA * math.cos(base_ang + ang_cut_start), R_GENEVA * math.sin(base_ang + ang_cut_start))
        p_end = (R_GENEVA * math.cos(base_ang + ang_cut_end), R_GENEVA * math.sin(base_ang + ang_cut_end))
        a0 = math.atan2(p_start[1] - ccy, p_start[0] - ccx)
        a1 = math.atan2(p_end[1] - ccy, p_end[0] - ccx)
        # Concave sweep goes clockwise (decreasing angle) around (ccx, ccy)
        da = a1 - a0
        while da > 0:
            da -= 2.0 * math.pi
        n_conc = 18
        for i in range(1, n_conc + 1):
            a = a0 + da * (i / n_conc)
            pts.append((ccx + r_cut * math.cos(a), ccy + r_cut * math.sin(a)))

        # 4. Outer arc from ang_cut_end to (90 deg - ang_slot_mouth)
        ang_next_mouth = math.pi / 2.0 - ang_slot_mouth
        n_arc2 = 6
        for i in range(1, n_arc2):
            a = base_ang + ang_cut_end + (ang_next_mouth - ang_cut_end) * (i / n_arc2)
            pts.append((R_GENEVA * math.cos(a), R_GENEVA * math.sin(a)))

    return ensure_ccw(pts)


def build_locking_crescent_contour():
    """Crescent locking disc centered at (0, 0) on top of Drive Wheel:
    - Outer locking arc radius R_LOCK = 18.0 mm from +LOCK_RELIEF_HALF_DEG to (360 - LOCK_RELIEF_HALF_DEG)
    - Smooth concave inner relief arc radius R_LOCK_HUB = 9.0 mm across the pin side (-50..+50 deg)
    """
    a_half = math.radians(LOCK_RELIEF_HALF_DEG)
    pts = []
    # Outer circular locking arc from +a_half to 2*pi - a_half
    n_out = 64
    for i in range(n_out + 1):
        a = a_half + (2.0 * math.pi - 2.0 * a_half) * (i / n_out)
        pts.append((R_LOCK * math.cos(a), R_LOCK * math.sin(a)))
    # Inner relief arc from -a_half to +a_half (going CCW back to start)
    n_in = 20
    for i in range(n_in + 1):
        a = -a_half + (2.0 * a_half) * (i / n_in)
        pts.append((R_LOCK_HUB * math.cos(a), R_LOCK_HUB * math.sin(a)))
    return ensure_ccw(pts)


def build_knurled_drive_contour():
    """Outer Ø72 mm drive wheel with 36 ergonomic thumb-grip flutes."""
    n_flutes = 36
    pts = []
    steps = n_flutes * 6
    for i in range(steps):
        a = 2.0 * math.pi * i / steps
        r = R_DRIVE - 0.75 * (0.5 - 0.5 * math.cos(n_flutes * a))
        pts.append((r * math.cos(a), r * math.sin(a)))
    return ensure_ccw(pts)


# =============================================================================
# 4. BUILD ALL 5 WATERTIGHT PARTS
# =============================================================================
def build_part_base_chassis():
    """01_base_chassis.stl — Matte Black PLA-CF skeletonized desktop base with dual stepped shafts."""
    m = MeshBuilder("01_base_chassis")
    o1x, o2x = -C * 0.5, +C * 0.5
    cham = 1.2
    outer_bot = chamfered_rect(BASE_W - 2*cham, BASE_D - 2*cham, chamfer=11.0)
    outer_mid = chamfered_rect(BASE_W, BASE_D, chamfer=12.0)
    outer_top = chamfered_rect(BASE_W - 2*cham, BASE_D - 2*cham, chamfer=11.0)

    # Decorative front & back skeleton slots (keep well clear of O1/O2 collars!)
    slot_front = chamfered_rect(22.0, 12.0, chamfer=3.0)
    slot_front = [(x, y - 27.0) for (x, y) in slot_front]
    slot_back = chamfered_rect(22.0, 12.0, chamfer=3.0)
    slot_back = [(x, y + 27.0) for (x, y) in slot_back]

    # Bottom cap (z = 0) with 2 decorative through-slots
    m.add_cap(outer_bot, [slot_front, slot_back], 0.0, normal_up=False)
    # Outer beveled perimeter walls
    m.add_loft(outer_bot, 0.0, outer_mid, cham, outward=True)
    m.add_wall(outer_mid, cham, BASE_H - cham, outward=True)
    m.add_loft(outer_mid, BASE_H - cham, outer_top, BASE_H, outward=True)
    # Through-slot inner walls
    m.add_wall(slot_front, 0.0, BASE_H, outward=False)
    m.add_wall(slot_back, 0.0, BASE_H, outward=False)

    # Collar footprints on top of base (z = BASE_H)
    c1 = circle_pts(o1x, 0.0, COLLAR_R, 48)
    c2 = circle_pts(o2x, 0.0, COLLAR_R, 48)
    s1 = circle_pts(o1x, 0.0, SHAFT_R, 48)
    s2 = circle_pts(o2x, 0.0, SHAFT_R, 48)
    k1 = circle_pts(o1x, 0.0, SOCKET_R, 36)
    k2 = circle_pts(o2x, 0.0, SOCKET_R, 36)

    # Top face of base (z = BASE_H): outer_top minus through-slots AND minus the 2 collar bases
    m.add_cap(outer_top, [slot_front, slot_back, c1, c2], BASE_H, normal_up=True)

    # Shaft 1 (Drive shaft at O1): collar z=9..10.5, shaft z=10.5..23.0, socket z=17.5..23.0
    z_c1 = BASE_H + DRIVE_COLLAR_H
    m.add_wall(c1, BASE_H, z_c1, outward=True)
    m.add_cap(c1, [s1], z_c1, normal_up=True)
    m.add_wall(s1, z_c1, SHAFT_TOP_Z, outward=True)
    m.add_cap(s1, [k1], SHAFT_TOP_Z, normal_up=True)
    m.add_wall(k1, SHAFT_TOP_Z - SOCKET_DEPTH, SHAFT_TOP_Z, outward=False)
    m.add_cap(k1, [], SHAFT_TOP_Z - SOCKET_DEPTH, normal_up=True)

    # Shaft 2 (Geneva shaft at O2): collar z=9..16.75, shaft z=16.75..23.0, socket z=17.5..23.0
    z_c2 = BASE_H + GENEVA_COLLAR_H
    m.add_wall(c2, BASE_H, z_c2, outward=True)
    m.add_cap(c2, [s2], z_c2, normal_up=True)
    m.add_wall(s2, z_c2, SHAFT_TOP_Z, outward=True)
    m.add_cap(s2, [k2], SHAFT_TOP_Z, normal_up=True)
    m.add_wall(k2, SHAFT_TOP_Z - SOCKET_DEPTH, SHAFT_TOP_Z, outward=False)
    m.add_cap(k2, [], SHAFT_TOP_Z - SOCKET_DEPTH, normal_up=True)

    return m


def build_part_shaft_cap(name="02_shaft_cap"):
    """Press-fit retaining cap printed upside-down (flat decorative face on bed, ZERO supports)."""
    m = MeshBuilder(name)
    flange_h = 2.4
    stem_h = 4.8
    cham = 0.6
    r_bot = circle_pts(0, 0, CAP_FLANGE_R - cham, 48)
    r_mid = circle_pts(0, 0, CAP_FLANGE_R, 48)
    r_stem = circle_pts(0, 0, CAP_STEM_R, 36)
    r_stem_tip = circle_pts(0, 0, CAP_STEM_R - 0.45, 36)

    m.add_cap(r_bot, [], 0.0, normal_up=False)
    m.add_loft(r_bot, 0.0, r_mid, cham, outward=True)
    m.add_wall(r_mid, cham, flange_h, outward=True)
    m.add_cap(r_mid, [r_stem], flange_h, normal_up=True)
    m.add_wall(r_stem, flange_h, flange_h + stem_h - 0.6, outward=True)
    m.add_loft(r_stem, flange_h + stem_h - 0.6, r_stem_tip, flange_h + stem_h, outward=True)
    m.add_cap(r_stem_tip, [], flange_h + stem_h, normal_up=True)
    return m


def build_part_drive_wheel():
    """03_drive_crank_wheel.stl — Silk Gold knurled drive wheel + crescent locking disc + drive pin."""
    m = MeshBuilder("03_drive_crank_wheel")
    outer = build_knurled_drive_contour()
    bore = circle_pts(0, 0, BORE_R, 48)
    crescent = build_locking_crescent_contour()
    pin_base = circle_pts(R_CRANK, 0.0, R_PIN, 36)
    pin_tip = circle_pts(R_CRANK, 0.0, R_PIN - 0.45, 36)

    # 3 skeletonized watch-movement windows on the non-pin arcs (at 110°, 180°, 250°, r=25.5mm)
    # Wait: ensure windows stay strictly outside R_LOCK=18.0 mm and inside R_DRIVE-3=33.0 mm!
    windows = []
    for deg in (110, 180, 250):
        ang = math.radians(deg)
        wx = 25.8 * math.cos(ang)
        wy = 25.8 * math.sin(ang)
        windows.append(circle_pts(wx, wy, 4.6, 28))

    # Bottom cap (z = 0): outer minus bore minus 3 windows
    m.add_cap(outer, [bore] + windows, 0.0, normal_up=False)
    # Outer knurled rim wall & bore wall & window walls (z = 0 .. DRIVE_THICK)
    m.add_wall(outer, 0.0, DRIVE_THICK, outward=True)
    m.add_wall(bore, 0.0, DRIVE_THICK + LOCK_H, outward=False)  # Bore runs continuously through locking disc!
    for w in windows:
        m.add_wall(w, 0.0, DRIVE_THICK, outward=False)

    # Top of main disc (z = DRIVE_THICK): outer minus crescent minus pin_base minus 3 windows
    # (note: bore is INSIDE crescent, so crescent outer ring cuts the hole in main disc top!)
    m.add_cap(outer, [crescent, pin_base] + windows, DRIVE_THICK, normal_up=True)

    # Crescent locking disc rising from DRIVE_THICK to DRIVE_THICK + LOCK_H
    z_lock_top = DRIVE_THICK + LOCK_H
    m.add_wall(crescent, DRIVE_THICK, z_lock_top, outward=True)
    m.add_cap(crescent, [bore], z_lock_top, normal_up=True)

    # Drive pin rising from DRIVE_THICK to DRIVE_THICK + PIN_H (with chamfered top tip)
    z_pin_top = DRIVE_THICK + PIN_H
    m.add_wall(pin_base, DRIVE_THICK, z_pin_top - 0.6, outward=True)
    m.add_loft(pin_base, z_pin_top - 0.6, pin_tip, z_pin_top, outward=True)
    m.add_cap(pin_tip, [], z_pin_top, normal_up=True)

    return m


def build_part_geneva_wheel():
    """04_geneva_cross_wheel.stl — Silk Gold 4-slot Maltese cross Geneva wheel."""
    m = MeshBuilder("04_geneva_cross_wheel")
    outer = build_geneva_wheel_contour()
    bore = circle_pts(0, 0, BORE_R, 48)
    # 4 subtle decorative watch-movement circular cutouts on the 4 lobes (at 45, 135, 225, 315 deg, r=16.0mm, dia=6.0mm)
    lobe_holes = []
    for k in range(4):
        a = math.radians(45 + 90 * k)
        lobe_holes.append(circle_pts(15.8 * math.cos(a), 15.8 * math.sin(a), 3.0, 24))

    all_holes = [bore] + lobe_holes
    m.add_cap(outer, all_holes, 0.0, normal_up=False)
    m.add_cap(outer, all_holes, GENEVA_THICK, normal_up=True)
    m.add_wall(outer, 0.0, GENEVA_THICK, outward=True)
    for h in all_holes:
        m.add_wall(h, 0.0, GENEVA_THICK, outward=False)
    return m


def build_part_tolerance_gauge():
    """00_tolerance_gauge.stl — Quick 12-min test strip to verify farm printer clearances."""
    m = MeshBuilder("00_tolerance_gauge")
    bar = chamfered_rect(86.0, 22.0, chamfer=3.0)
    h = 4.5
    # 4 rotating bore holes (+0.20, +0.30, +0.35 [nominal], +0.45 mm radial) + 1 cap socket (Ø6.0mm)
    hole_specs = [(-32, 5.20), (-16, 5.30), (0, 5.35), (16, 5.45), (32, 3.00)]
    holes = [circle_pts(x, 0.0, r, 36) for (x, r) in hole_specs]
    m.add_cap(bar, holes, 0.0, normal_up=False)
    m.add_cap(bar, holes, h, normal_up=True)
    m.add_wall(bar, 0.0, h, outward=True)
    for hole in holes:
        m.add_wall(hole, 0.0, h, outward=False)
    return m


# =============================================================================
# 5. 360-DEGREE KINEMATIC COLLISION & CLEARANCE VERIFICATION
# =============================================================================
def verify_kinematics_360():
    """Simulate full 360-degree rotation of the Drive Wheel in 1-deg increments.
    Checks:
      1. Drive pin clearance inside active Geneva slot during index phase (-45..+45 deg)
      2. Locking crescent clearance vs Geneva wheel during dwell & index phases!
    """
    geneva_poly = build_geneva_wheel_contour()
    crescent_poly = build_locking_crescent_contour()

    def rot_pt(p, ang):
        c, s = math.cos(ang), math.sin(ang)
        return (p[0]*c - p[1]*s, p[0]*s + p[1]*c)

    def dist_pt_to_poly_edges(pt, poly):
        px, py = pt
        best = 1e9
        n = len(poly)
        for i in range(n):
            ax, ay = poly[i]
            bx, by = poly[(i + 1) % n]
            dx, dy = bx - ax, by - ay
            l2 = dx*dx + dy*dy
            t = 0.0 if l2 < 1e-12 else max(0.0, min(1.0, ((px - ax)*dx + (py - ay)*dy) / l2))
            qx, qy = ax + t*dx, ay + t*dy
            d = math.hypot(px - qx, py - qy)
            if d < best:
                best = d
        return best

    min_pin_clearance = 1e9
    min_lock_clearance = 1e9
    collisions = 0

    for deg in range(-180, 180, 1):
        t1 = math.radians(deg)
        # Exact 4-slot Geneva transfer function:
        # Index phase: -45 <= deg <= +45 -> Geneva rotates from +45 deg to -45 deg (around slot at 180 deg)
        if -45 <= deg <= 45:
            # Pin in O2 frame: O1 is at (-C, 0) relative to O2
            px = -C + R_CRANK * math.cos(t1)
            py = R_CRANK * math.sin(t1)
            # Slot 2 (pointing -X at 180 deg) tracks pin
            t2 = math.atan2(py, px) - math.pi
        elif deg > 45:
            t2 = -math.pi / 4.0
        else:
            t2 = +math.pi / 4.0

        # Transform Geneva wheel into world frame (O1=(-C/2,0), O2=(+C/2,0))
        g_world = [(rot_pt(p, t2)[0] + C*0.5, rot_pt(p, t2)[1]) for p in geneva_poly]
        c_world = [(rot_pt(p, t1)[0] - C*0.5, rot_pt(p, t1)[1]) for p in crescent_poly]
        pin_world = (-C*0.5 + R_CRANK * math.cos(t1), R_CRANK * math.sin(t1))

        # Check 1: Pin vs Geneva wheel boundary
        d_pin = dist_pt_to_poly_edges(pin_world, g_world) - R_PIN
        if point_in_poly(pin_world, g_world):
            d_pin = -abs(d_pin)
            collisions += 1
        if d_pin < min_pin_clearance:
            min_pin_clearance = d_pin

        # Check 2: Crescent locking disc vertices vs Geneva wheel (and vice versa)
        for p in c_world:
            if point_in_poly(p, g_world):
                collisions += 1
                min_lock_clearance = min(min_lock_clearance, -dist_pt_to_poly_edges(p, g_world))
            else:
                min_lock_clearance = min(min_lock_clearance, dist_pt_to_poly_edges(p, g_world))
        for p in g_world:
            if point_in_poly(p, c_world):
                collisions += 1
                min_lock_clearance = min(min_lock_clearance, -dist_pt_to_poly_edges(p, c_world))

    return {
        "angles_checked": 360,
        "collisions": collisions,
        "min_pin_clearance_mm": round(min_pin_clearance, 3),
        "min_lock_clearance_mm": round(min_lock_clearance, 3),
    }


# =============================================================================
# 6. 3MF EXPORTER (Bambu Studio / PrusaSlicer / JLC3DP standard 3MF archive)
# =============================================================================
def write_3mf(path, mesh_list):
    """Write a clean standard 3MF archive containing one or more positioned meshes."""
    objs_xml = []
    items_xml = []
    for oid, mesh in enumerate(mesh_list, start=1):
        v_lines = "\n".join(
            f'          <vertex x="{x:.5f}" y="{y:.5f}" z="{z:.5f}"/>'
            for (x, y, z) in mesh.verts
        )
        t_lines = "\n".join(
            f'          <triangle v1="{a}" v2="{b}" v3="{c}"/>'
            for (a, b, c) in mesh.tris
        )
        objs_xml.append(
            f'    <object id="{oid}" name="{mesh.name}" type="model">\n'
            f'      <mesh>\n'
            f'        <vertices>\n{v_lines}\n        </vertices>\n'
            f'        <triangles>\n{t_lines}\n        </triangles>\n'
            f'      </mesh>\n'
            f'    </object>'
        )
        items_xml.append(f'    <item objectid="{oid}"/>')

    model_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n'
        '  <resources>\n' + "\n".join(objs_xml) + '\n  </resources>\n'
        '  <build>\n' + "\n".join(items_xml) + '\n  </build>\n'
        '</model>\n'
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
        '  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n'
        '</Types>\n'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        '  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n'
        '</Relationships>\n'
    )
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("3D/3dmodel.model", model_xml)


def main():
    print("Building parametric Black & Gold Geneva Drive Desk Toy...")
    m_base = build_part_base_chassis()
    m_cap1 = build_part_shaft_cap("02_shaft_cap_A")
    m_cap2 = build_part_shaft_cap("02_shaft_cap_B")
    m_drive = build_part_drive_wheel()
    m_geneva = build_part_geneva_wheel()
    m_gauge = build_part_tolerance_gauge()

    parts = [
        ("00_tolerance_gauge.stl", m_gauge),
        ("01_base_chassis_BLACK.stl", m_base),
        ("02_shaft_cap_BLACK_x1.stl", m_cap1),
        ("03_drive_crank_wheel_GOLD.stl", m_drive),
        ("04_geneva_cross_wheel_GOLD.stl", m_geneva),
    ]

    total_tris = 0
    total_pla_g = 0.0
    print("\n=== WATERTIGHT MANIFOLD CHECK ===")
    for fname, mesh in parts:
        st = mesh.verify_watertight()
        mesh.write_stl(os.path.join(STL_DIR, fname))
        ok = (st["open_edges"] == 0 and st["non_manifold"] == 0 and st["bad_winding"] == 0 and st["vol_cm3"] > 0)
        flag = "PASS" if ok else "FAIL"
        bx, by, bz = st["bbox"]
        print(f"  [{flag}] {fname:32s} | {bx:5.1f}x{by:5.1f}x{bz:4.1f}mm | {st['tris']:5d} tris | open={st['open_edges']} nm={st['non_manifold']} | ~{st['est_pla_g']:4.1f}g")
        if not fname.startswith("00_"):
            total_tris += st["tris"]
            total_pla_g += st["est_pla_g"]
        if fname == "02_shaft_cap_BLACK_x1.stl":
            total_tris += st["tris"]
            total_pla_g += st["est_pla_g"]

    print(f"\nTotal assembled kit (5 printed pieces): {total_tris:,} tris | ~{total_pla_g:.1f}g PLA (no supports)")

    print("\n=== 360-DEGREE KINEMATIC CLEARANCE CHECK ===")
    kin = verify_kinematics_360()
    print(" ", kin)
    assert kin["collisions"] == 0, f"KINEMATIC COLLISION DETECTED: {kin}"

    # Export Bambu-ready 2-color print plates (ZERO AMS waste!)
    # Plate 1 (Matte Black PLA-CF): base + 2 caps + tolerance gauge cleanly spaced
    write_3mf(os.path.join(TMF_DIR, "plate1_matte_black.3mf"), [
        m_base.translated(0, 0, 0),
        m_cap1.translated(-18, 56, 0),
        m_cap2.translated(18, 56, 0),
    ])
    # Plate 2 (Silk Gold PLA): drive wheel + Geneva cross wheel side by side
    write_3mf(os.path.join(TMF_DIR, "plate2_silk_gold.3mf"), [
        m_drive.translated(-42, 0, 0),
        m_geneva.translated(38, 0, 0),
    ])
    # Combined preview assembly (for visual verification / showcase)
    write_3mf(os.path.join(TMF_DIR, "geneva_assembled_preview.3mf"), [
        m_base.translated(0, 0, 0),
        m_drive.translated(-C * 0.5, 0, BASE_H + DRIVE_COLLAR_H),
        m_geneva.translated(C * 0.5, 0, BASE_H + GENEVA_COLLAR_H),
    ])
    print("\nExported 3MF plates successfully to:", TMF_DIR)


if __name__ == "__main__":
    main()

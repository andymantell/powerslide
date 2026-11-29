"""Builds the road bike in Blender: a modern carbon disc-brake race bike with
deep-section wheels, drop bars and a 2x drivetrain. Exports
src/assets/models/bike.glb (plain glTF, no meshopt) with this node tree
(three.js space: +Y up, -Z forward, +X the rider's right, metres, ground y = 0):

  bike                root, at the origin
    frame             frame, seatpost, saddle, rear brake, derailleurs, chain,
                      cassette: everything that neither steers nor spins
    steer             at the bottom of the head tube, on the steering axis;
                      its local +Y runs up the axis, so rotation.y steers
      cockpit         fork, stem, bars, tape, hoods, levers, front brake
      wheelF          front hub (0, 0.336, -0.495); rotation.x spins it
        wheelF_mesh
      hoodL hoodR     markers: palms on the brake hoods (L is -X)
      dropL dropR     markers: hands in the drops (centre of the bar)
    wheelR            rear hub (0, 0.336, 0.495); rotation.x spins it
      wheelR_mesh
    crank             bottom bracket (0, 0.266, 0.085); rotation.x spins it.
                      At 0 the right crank points forward, level.
      crank_mesh      arms, spider, chainrings (drive side on +X)
      pedalL pedalR   at the outer face of each crank arm end, on the pedal
                      axle; counter-rotate about X to keep the pedals level
        pedalL_mesh pedalR_mesh
    saddle            marker: top of the saddle where the sit bones rest

Materials are named and replaced in the game: paint, accent, carbon, tyre,
metal, tape, saddle, rubber. Built Z-up in Blender; the exporter converts to
Y-up, so Blender +Y becomes three.js -Z (the front).

  python tools/blender/bike.py [preview_dir]

With a directory, also renders review JPGs of the exported file into it.
"""
import math
import os
import sys

import bpy  # noqa: I001 (bpy must load before bmesh/mathutils)
import bmesh
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'assets', 'models', 'bike.glb')

X = Vector((1, 0, 0))
MATS = ['paint', 'accent', 'carbon', 'tyre', 'metal', 'tape', 'saddle', 'rubber']
MI = {n: i for i, n in enumerate(MATS)}

# Geometry (Blender space: X right, Y forward, Z up).
WHEEL_R = 0.336
HUB_F = Vector((0, 0.495, WHEEL_R))
HUB_R = Vector((0, -0.495, WHEEL_R))
BB = Vector((0, -0.085, 0.266))
CRANK = 0.1725
SEAT_ANGLE = math.radians(73.5)
HEAD_ANGLE = math.radians(73)
RAKE = 0.045
SADDLE_H = 0.74        # BB to saddle top, along the seat tube
BAR_W = 0.42           # centre to centre at the hoods
CHAINLINE = 0.046

ST = Vector((0, -math.cos(SEAT_ANGLE), math.sin(SEAT_ANGLE)))    # up the seat tube
AX = Vector((0, -math.cos(HEAD_ANGLE), math.sin(HEAD_ANGLE)))    # up the steering axis
FWD = Vector((0, math.sin(HEAD_ANGLE), math.cos(HEAD_ANGLE)))    # forward, square to the axis
AX0 = HUB_F - FWD * RAKE                                         # axis point level with the hub

# Distances up the steering axis from AX0.
T_CROWN = 0.362
T_HT0, T_HT1 = 0.380, 0.542
T_STEM = 0.584


def axis(t):
    return AX0 + AX * t


def seat(s):
    return BB + ST * s


STEM_DIR = Vector((0, math.cos(math.radians(11)), math.sin(math.radians(11))))
BAR_C = axis(T_STEM) + STEM_DIR * 0.10      # bar clamp centre
SADDLE_TOP = seat(SADDLE_H)


def mat(name, colour, rough=0.6, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


def spline(ctrl, per=4):
    """Catmull-Rom through tuples of any length; returns a list of tuples."""
    out = []
    n = len(ctrl)
    for i in range(n - 1):
        p0, p1, p2, p3 = ctrl[max(i - 1, 0)], ctrl[i], ctrl[i + 1], ctrl[min(i + 2, n - 1)]
        for k in range(per):
            t = k / per
            out.append(tuple(
                0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
                for a, b, c, d in zip(p0, p1, p2, p3)))
    out.append(tuple(ctrl[-1]))
    return out


def thin(rows, max_angle=14.0, max_len=0.06):
    """Drops samples from a swept path where it runs straight."""
    keep = [rows[0]]
    last_dir = None
    for i in range(1, len(rows) - 1):
        a, b, c = Vector(keep[-1][:3]), Vector(rows[i][:3]), Vector(rows[i + 1][:3])
        d0 = last_dir or (b - a).normalized()
        if d0.angle((c - b).normalized(), 0) > math.radians(max_angle) or (c - a).length > max_len:
            keep.append(rows[i])
            last_dir = (c - b).normalized()
    keep.append(rows[-1])
    return keep


class Part:
    """One mesh under construction."""

    def __init__(self):
        self.bm = bmesh.new()

    def skin(self, rings, m, caps=True, loop=False, matfn=None):
        """Quads between successive rings (each ring is closed)."""
        bm = self.bm
        vr = [[bm.verts.new(p) for p in r] for r in rings]
        n, k = len(vr), len(vr[0])
        for i in range(n if loop else n - 1):
            a, b = vr[i], vr[(i + 1) % n]
            for j in range(k):
                f = bm.faces.new((a[j], a[(j + 1) % k], b[(j + 1) % k], b[j]))
                f.material_index = MI[matfn(i, j) if matfn else m]
        if caps and not loop:
            for r in (vr[0], vr[-1]):
                bm.faces.new(r).material_index = MI[m]

    def loft(self, pts, secs, m, side=X, up=None, nseg=14, rect=False, **kw):
        """Sweeps superellipse sections (a across, b in the other direction,
        exponent n) along a path. `side` is carried along the path; with `up`
        the section's b direction stays as close to it as it can."""
        pts = [Vector(p) for p in pts]
        rings = []
        sd = Vector(side)
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            if up is not None:
                u = (Vector(up) - Vector(up).dot(t) * t).normalized()
                sd = t.cross(u)
            else:
                sd = (sd - sd.dot(t) * t).normalized()
                u = sd.cross(t)
            a, b = secs[i][0], secs[i][1]
            n = secs[i][2] if len(secs[i]) > 2 else 2.0
            ring = []
            if rect:
                for cx, cy in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
                    ring.append(p + sd * (a * cx) + u * (b * cy))
            else:
                for j in range(nseg):
                    th = math.tau * j / nseg
                    c, s = math.cos(th), math.sin(th)
                    ring.append(p + sd * (a * math.copysign(abs(c) ** (2 / n), c))
                                + u * (b * math.copysign(abs(s) ** (2 / n), s)))
            rings.append(ring)
        self.skin(rings, m, **kw)

    def tube(self, p0, p1, keys, m, **kw):
        """Straight loft: keys are (t, a, b[, n]) along p0..p1."""
        p0, p1 = Vector(p0), Vector(p1)
        self.loft([p0.lerp(p1, k[0]) for k in keys], [k[1:] for k in keys], m, **kw)

    def sweep(self, ctrl, m, per=4, **kw):
        """Loft along a spline through (x, y, z, a, b[, n]) control rows."""
        rows = spline(ctrl, per)
        self.loft([r[:3] for r in rows], [r[3:] for r in rows], m, **kw)

    def lathe(self, origin, ax, prof, m, segs=16, loop=False, rfn=None, **kw):
        """Spins a profile of (height along ax, radius) around an axis. With
        loop the profile is a closed outline (a ring, like a tyre)."""
        ax = Vector(ax).normalized()
        e1 = ax.orthogonal().normalized() if abs(ax.x) < 0.99 else Vector((0, 1, 0))
        e2 = ax.cross(e1)
        rings = []
        for i, (h, r) in enumerate(prof):
            ring = []
            for k in range(segs):
                a = math.tau * k / segs
                rr = rfn(i, k, r) if rfn else r
                ring.append(Vector(origin) + ax * h + (e1 * math.cos(a) + e2 * math.sin(a)) * rr)
            rings.append(ring)
        self.skin(rings, m, loop=loop, **kw)

    def finish(self, name, parent, sharp=50):
        bm = self.bm
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for n in MATS:
            me.materials.append(bpy.data.materials[n])
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(sharp))
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        # Geometry was built in world space: move it into the parent's space.
        me.transform(parent.matrix_world.inverted())
        o.parent = parent
        return o


def empty(name, parent, loc, rot=None):
    o = bpy.data.objects.new(name, None)
    o.empty_display_size = 0.03
    bpy.context.scene.collection.objects.link(o)
    world = Matrix.Translation(Vector(loc)) @ (rot or Matrix.Identity(4))
    o.parent = parent
    o.matrix_world = world
    if parent:
        o.matrix_parent_inverse = Matrix.Identity(4)
        o.matrix_basis = parent.matrix_world.inverted() @ world
    bpy.context.view_layer.update()
    return o


# --------------------------------------------------------------------- frame

def frame(p):
    # Head tube, tapered, a little deeper than wide.
    p.tube(axis(T_HT0), axis(T_HT1), [(0, 0.031, 0.035, 2.4), (0.25, 0.0285, 0.033, 2.4), (0.7, 0.0265, 0.031, 2.4),
                                      (1, 0.026, 0.030, 2.4)], 'paint', nseg=16)
    # Down tube: big rounded box, with a decal panel on each side.
    def dt_mat(i, j):
        return 'accent' if 2 <= i <= 4 and j in (15, 0, 7, 8) else 'paint'
    p.tube(BB + Vector((0, 0.004, 0.006)), axis(0.428),
           [(0, 0.036, 0.026, 3.2), (0.1, 0.034, 0.027, 3.2), (0.22, 0.031, 0.029, 3.2), (0.5, 0.029, 0.031, 3.2),
            (0.78, 0.028, 0.032, 3.2), (0.92, 0.028, 0.033, 3.0), (1, 0.027, 0.034, 3.0)], 'paint', nseg=16,
           matfn=dt_mat)
    # Seat tube and the integrated seat mast top, with an accent band.
    p.tube(BB, seat(0.535), [(0, 0.032, 0.024, 2.6), (0.12, 0.022, 0.022, 2.6), (0.3, 0.017, 0.022, 2.6),
                             (0.74, 0.016, 0.021, 2.6), (0.80, 0.017, 0.021, 2.6), (0.88, 0.019, 0.022, 2.6),
                             (0.97, 0.019, 0.023, 2.6), (1, 0.017, 0.0215, 2.6)], 'paint', nseg=14,
           matfn=lambda i, j: 'accent' if i == 3 else 'paint')
    # Top tube, sloping, wide and flat at the head tube.
    p.tube(seat(0.490), axis(0.517),
           [(0, 0.014, 0.0145, 3), (0.12, 0.016, 0.0145, 3), (0.5, 0.020, 0.0155, 3), (0.85, 0.025, 0.019, 3),
            (1, 0.027, 0.022, 3)], 'paint', nseg=14)
    # Bottom bracket shell.
    p.lathe(BB, X, [(-0.043, 0.031), (0.043, 0.031)], 'paint', segs=20)
    p.lathe(BB, X, [(-0.047, 0.023), (0.047, 0.023)], 'metal', segs=14)
    for s in (-1, 1):
        # Chainstays: tall and narrow by the tyre and chainrings, then out to the dropout.
        p.sweep([(s * 0.026, BB.y - 0.012, BB.z - 0.002, 0.009, 0.021, 3),
                 (s * 0.027, BB.y - 0.075, BB.z + 0.006, 0.008, 0.019, 3),
                 (s * 0.031, BB.y - 0.13, BB.z + 0.016, 0.008, 0.017, 3),
                 (s * 0.048, BB.y - 0.22, BB.z + 0.036, 0.008, 0.014, 2.6),
                 (s * 0.066, BB.y - 0.33, BB.z + 0.058, 0.007, 0.012, 2.4),
                 (s * 0.0745, HUB_R.y + 0.004, HUB_R.z, 0.006, 0.010, 2.2)], 'paint', nseg=10)
        # Dropped seatstays, thin, bowed around the tyre.
        j = seat(0.385)
        p.sweep([(s * 0.0745, HUB_R.y + 0.002, HUB_R.z + 0.006, 0.0055, 0.008),
                 (s * 0.064, HUB_R.y + 0.09, HUB_R.z + 0.10, 0.0055, 0.0075),
                 (s * 0.046, HUB_R.y + 0.19, HUB_R.z + 0.205, 0.006, 0.0075),
                 (s * 0.027, j.y - 0.045, j.z - 0.045, 0.007, 0.008),
                 (s * 0.009, j.y - 0.007, j.z - 0.005, 0.008, 0.008)], 'paint', nseg=8)
        # Dropout and thru-axle end.
        p.lathe(HUB_R, X, [(s * 0.0685, 0.015), (s * 0.080, 0.013)], 'paint', segs=12)
        p.lathe(HUB_R, X, [(s * 0.079, 0.007), (s * 0.084, 0.006)], 'metal', segs=8)
    # Seatpost (D-shaped carbon), clamp head and saddle rails.
    p.tube(seat(0.47), seat(SADDLE_H - 0.046), [(0, 0.0115, 0.0175, 2.6), (0.93, 0.0115, 0.0175, 2.6),
                                                (1, 0.013, 0.02, 2.6)], 'carbon', nseg=12)
    clamp = seat(SADDLE_H - 0.043)
    p.lathe(clamp, X, [(-0.029, 0.009), (-0.026, 0.0115), (0.026, 0.0115), (0.029, 0.009)], 'carbon', segs=10)
    saddle(p)
    cassette(p)
    chain(p)
    rear_mech(p)
    front_mech(p)
    # Rear flat-mount caliper on the left chainstay.
    c = HUB_R + Vector((-0.0555, 0.062, 0.030))
    d = Vector((0, 0.9, 0.3)).normalized()
    p.tube(c - d * 0.03, c + d * 0.03, [(0, 0.012, 0.008, 4), (0.15, 0.015, 0.012, 4), (0.85, 0.015, 0.012, 4),
                                        (1, 0.012, 0.008, 4)], 'metal', nseg=8)


def saddle(p):
    top = SADDLE_TOP.z
    y0 = SADDLE_TOP.y - 0.130          # rear edge
    length = 0.255
    table = [(0.0, 0.030, 0.008), (0.03, 0.052, 0.012), (0.10, 0.067, 0.014), (0.24, 0.069, 0.014),
             (0.40, 0.056, 0.014), (0.56, 0.033, 0.013), (0.72, 0.023, 0.012), (0.88, 0.019, 0.011),
             (0.96, 0.016, 0.010), (1.0, 0.009, 0.006)]
    rings = []
    for u, w, hh in spline(table, 3):
        kick = 0.008 * max(0.0, 1 - u / 0.3) ** 2 - 0.005 * max(0.0, (u - 0.65) / 0.35) ** 2
        droop = 0.016 * (1 - u) ** 1.5 + 0.003
        ring = []
        for j in range(12):
            th = math.tau * j / 12
            c, s = math.cos(th), math.sin(th)
            x = w * math.copysign(abs(c) ** (2 / 2.6), c)
            z = hh * math.copysign(abs(s) ** (2 / 2.6), s)
            ring.append(Vector((x, y0 + u * length, top + kick - hh + z - droop * (x / w) ** 2)))
        rings.append(ring)
    p.skin(rings, 'saddle')
    for s in (-1, 1):
        p.sweep([(s * 0.026, y0 + 0.035, top - 0.026, 0.0035, 0.0035),
                 (s * 0.024, SADDLE_TOP.y - 0.045, top - 0.0435, 0.0035, 0.0035),
                 (s * 0.022, SADDLE_TOP.y + 0.045, top - 0.0435, 0.0035, 0.0035),
                 (s * 0.008, y0 + length - 0.03, top - 0.020, 0.0035, 0.0035)], 'metal', per=3, nseg=6)


COGS = 10
COG_X0, COG_DX = 0.0612, 0.0038
COG_R0, COG_R1 = 0.0235, 0.062


def cog_r(i):
    return COG_R0 + (COG_R1 - COG_R0) * i / (COGS - 1)


def cassette(p):
    prof = [(COG_X0 + 0.004, 0.017)]
    for i in range(COGS):
        x = COG_X0 - i * COG_DX
        r = cog_r(i)
        prof += [(x + 0.0011, r - 0.006), (x + 0.0011, r), (x - 0.0011, r), (x - 0.0011, r - 0.004)]
    prof.append((prof[-1][0] - 0.002, 0.02))
    p.lathe(HUB_R, X, prof, 'metal', segs=24,
            rfn=lambda i, k, r: r + (0.0012 if k % 2 else -0.0012) if 1 <= i <= COGS * 4 and (i - 1) % 4 in (1, 2) else r)


def belt(circles):
    """Polyline round a set of sprockets: (centre, radius, +1 ccw / -1 cw)."""
    tans = []
    n = len(circles)
    for i in range(n):
        c1, r1, s1 = circles[i]
        c2, r2, s2 = circles[(i + 1) % n]
        d = c2 - c1
        phi = math.atan2(d.y, d.x) - math.acos(-(s2 * r2 - s1 * r1) / d.length)
        w = Vector((math.cos(phi), math.sin(phi)))
        tans.append((c1 + w * (s1 * r1), c2 + w * (s2 * r2)))
    pts = []
    for i in range(n):
        a, b = tans[i]
        steps = max(2, int((b - a).length / 0.0005))
        pts += [a.lerp(b, k / steps) for k in range(steps)]
        c, r, s = circles[(i + 1) % n]
        a0 = math.atan2(b.y - c.y, b.x - c.x)
        nxt = tans[(i + 1) % n][0]
        a1 = math.atan2(nxt.y - c.y, nxt.x - c.x)
        da = (a1 - a0) * s % math.tau
        steps = max(2, int(da * r / 0.0005))
        pts += [c + Vector((math.cos(a0 + s * da * k / steps), math.sin(a0 + s * da * k / steps))) * r
                for k in range(steps)]
    return pts


CHAIN_COG = 4
PULLEY_R = 0.021
JOCKEY = HUB_R + Vector((CHAINLINE, 0.026, -0.088))
IDLER = HUB_R + Vector((CHAINLINE, 0.062, -0.156))


def chain(p):
    """Half-inch links, wide and narrow in turn, round the big ring, a middle
    cog and the derailleur pulleys (seen from the drive side, +Y to the right)."""
    v2 = lambda v: Vector((v.y, v.z))
    path = belt([(v2(HUB_R), cog_r(CHAIN_COG) - 0.001, -1), (v2(BB), 50 * 0.0127 / math.tau, -1),
                 (v2(IDLER), PULLEY_R - 0.001, -1), (v2(JOCKEY), PULLEY_R - 0.001, 1)])
    acc = [0.0]
    for a, b in zip(path, path[1:] + path[:1]):
        acc.append(acc[-1] + (b - a).length)
    total = acc[-1]
    links = round(total / 0.0127 / 2) * 2
    joints = []
    k = 0
    for i in range(links):
        s = total * i / links
        while acc[k + 1] < s:
            k += 1
        joints.append(Vector((CHAINLINE, path[k].x, path[k].y)))
    for i in range(links):
        a, b = joints[i], joints[(i + 1) % links]
        d = (b - a).normalized() * 0.0035
        p.loft([a - d, b + d], [(0.0036, 0.0042)] * 2 if i % 2 else [(0.0021, 0.0036)] * 2, 'metal', rect=True)


def rear_mech(p):
    hx = 0.068
    knuckle = HUB_R + Vector((hx, -0.006, -0.030))
    # Hanger from the dropout, B-knuckle, parallelogram and P-knuckle.
    p.tube(HUB_R + Vector((0.073, 0, -0.004)), knuckle + Vector((0.004, 0, -0.004)),
           [(0, 0.003, 0.012, 3), (1, 0.003, 0.009, 3)], 'paint', nseg=8)
    p.lathe(knuckle, X, [(-0.010, 0.010), (0.009, 0.011)], 'carbon', segs=10)
    pk = JOCKEY + Vector((0.016, 0.002, 0.012))
    p.loft([knuckle + Vector((0.002, 0, 0)), knuckle.lerp(pk, 0.5) + Vector((0.006, -0.006, 0)), pk],
           [(0.011, 0.012, 3.5), (0.012, 0.014, 3.5), (0.010, 0.011, 3.5)], 'carbon', nseg=8)
    p.lathe(Vector((JOCKEY.x + 0.004, pk.y, pk.z)), X, [(0, 0.0125), (0.022, 0.0115)], 'carbon', segs=10)
    # Cage plates and pulleys.
    d = (IDLER - JOCKEY).normalized()
    for dx in (-0.0062, 0.0062):
        o = Vector((dx, 0, 0))
        p.tube(JOCKEY - d * 0.012 + o, IDLER + d * 0.012 + o,
               [(0, 0.0012, 0.006, 3), (0.1, 0.0012, 0.011, 3), (0.5, 0.0012, 0.008, 3), (0.9, 0.0012, 0.011, 3),
                (1, 0.0012, 0.006, 3)], 'metal', nseg=8)
    for c in (JOCKEY, IDLER):
        p.lathe(c, X, [(-0.0022, PULLEY_R - 0.004), (-0.0012, PULLEY_R), (0.0012, PULLEY_R), (0.0022, PULLEY_R - 0.004)],
                'carbon', segs=11, rfn=lambda i, k, r: r + (0.0015 if k % 2 else -0.0015) if i in (1, 2) else r)
        p.lathe(c, X, [(-0.0075, 0.004), (0.0075, 0.004)], 'metal', segs=6)


def front_mech(p):
    top = BB + Vector((CHAINLINE, 0, 0.101))
    for dx in (-0.0075, 0.0075):
        rows = []
        for k in range(6):
            a = math.radians(118 - k * 12)
            r = 0.1065
            rows.append((CHAINLINE + dx, BB.y + math.cos(a) * r, BB.z + math.sin(a) * r, 0.0012, 0.009 - 0.0005 * k, 3))
        p.loft([r[:3] for r in rows], [r[3:] for r in rows], 'metal', nseg=8)
    body = top + Vector((-0.012, -0.030, 0.026))
    p.tube(body + Vector((-0.016, -0.004, 0)), body + Vector((0.012, 0.008, 0)),
           [(0, 0.009, 0.013, 2.6), (0.5, 0.010, 0.014, 2.6), (1, 0.007, 0.010, 2.6)], 'carbon', nseg=10, side=(0, 1, 0))


# ------------------------------------------------------------------- cockpit

def bar_side(p, s):
    c = BAR_C
    tops = [(0, 0, 0), (0.03, 0, 0), (0.06, 0, 0), (0.09, 0, 0)]
    rest = [(0.09, 0, 0), (0.125, 0, 0), (0.155, 0.0005, 0), (0.180, 0.004, 0), (0.198, 0.014, -0.0005),
            (0.2075, 0.030, -0.002), (0.21, 0.047, -0.005), (0.2105, 0.064, -0.012), (0.211, 0.076, -0.027),
            (0.212, 0.080, -0.048), (0.213, 0.074, -0.074), (0.214, 0.058, -0.098), (0.215, 0.034, -0.115),
            (0.216, 0.006, -0.124), (0.217, -0.022, -0.127), (0.218, -0.050, -0.128)]
    w = lambda r: (s * r[0], c.y + r[1], c.z + r[2])
    # Bare carbon tops with the fat clamp section, then the taped part.
    radii = [0.0159, 0.0159, 0.0125, 0.012]
    p.loft([w(r) for r in tops], [(a, a) for a in radii], 'carbon', nseg=12, side=(0, 1, 0))
    rows = thin(spline([w(r) for r in rest], 8), 9, 0.05)
    p.loft(rows, [(0.0142, 0.0142)] * len(rows), 'tape', nseg=10, side=(0, 1, 0))
    end = Vector(w(rest[-1]))
    p.lathe(end, (0, -1, -0.02), [(-0.002, 0.0135), (0.004, 0.0125), (0.006, 0.009)], 'rubber', segs=10)
    # Hood: a rubber body off the top of the hook, rising to the horn.
    bx = s * 0.2105
    hood = [(0.048, -0.006, 0.0140, 0.017), (0.072, -0.003, 0.0150, 0.020), (0.096, 0.003, 0.0150, 0.0205),
            (0.117, 0.012, 0.0145, 0.020), (0.131, 0.026, 0.0135, 0.017), (0.139, 0.042, 0.0115, 0.013),
            (0.142, 0.054, 0.0095, 0.008), (0.1425, 0.059, 0.005, 0.004)]
    p.sweep([(bx - s * 0.006 * min(1, (r[0] - 0.05) / 0.06), c.y + r[0], c.z + r[1], r[2], r[3], 2.6) for r in hood],
            'rubber', per=3, nseg=12)
    # Brake lever blade and the shift paddle behind it.
    lx = bx - s * 0.006
    lever = [(0.124, -0.004, 0.0085, 0.0045), (0.138, -0.030, 0.0085, 0.004), (0.142, -0.062, 0.0075, 0.0035),
             (0.136, -0.095, 0.007, 0.0035), (0.127, -0.120, 0.0065, 0.003), (0.122, -0.130, 0.005, 0.0025)]
    p.sweep([(lx + s * 0.004 * k / 5, c.y + r[0], c.z + r[1], r[2], r[3], 3) for k, r in enumerate(lever)],
            'carbon', per=3, nseg=8)
    p.sweep([(lx - s * 0.006, c.y + 0.120, c.z - 0.010, 0.003, 0.006, 3),
             (lx - s * 0.009, c.y + 0.128, c.z - 0.040, 0.003, 0.007, 3),
             (lx - s * 0.010, c.y + 0.128, c.z - 0.068, 0.0025, 0.005, 3)], 'carbon', per=2, nseg=6)


def cockpit(p):
    for s in (-1, 1):
        # Fork blade, crown to dropout; the two meet under the head tube.
        tip = HUB_F + Vector((s * 0.0565, 0, 0))
        top = axis(0.352)
        rows = [(s * 0.004, *axis(0.386).yz, 0.020, 0.029, 2.6),
                (s * 0.026, *axis(0.380).yz, 0.019, 0.028, 2.6),
                (s * 0.044, *axis(0.366).yz, 0.015, 0.026, 2.6),
                (s * 0.0515, *top.yz, 0.012, 0.024, 2.6)]
        for t, a, b in ((0.2, 0.011, 0.021), (0.45, 0.0105, 0.018), (0.7, 0.0095, 0.015), (0.88, 0.0085, 0.012)):
            q = top.lerp(HUB_F, t)
            rows.append((s * (0.0515 + 0.005 * t), q.y, q.z, a, b, 2.6))
        rows.append((tip.x, tip.y, tip.z + 0.002, 0.0075, 0.010, 2.6))
        srows = spline(rows, 4)
        n = len(srows)
        p.loft([r[:3] for r in srows], [r[3:] for r in srows], 'paint', up=FWD, nseg=12,
               matfn=lambda i, j: 'accent' if i >= n - 10 else 'paint')
        p.lathe(HUB_F, X, [(s * 0.0505, 0.013), (s * 0.064, 0.012)], 'accent', segs=12)
        p.lathe(HUB_F, X, [(s * 0.063, 0.0065), (s * 0.068, 0.0055)], 'metal', segs=8)
        bar_side(p, s)
    # Crown race, headset cover, spacers, stem clamp and top cap up the axis.
    p.lathe(AX0, AX, [(T_CROWN - 0.004, 0.027), (T_HT0 - 0.004, 0.032), (T_HT0 + 0.002, 0.032)], 'paint', segs=16)
    p.lathe(AX0, AX, [(T_HT1 - 0.002, 0.027), (T_HT1 + 0.008, 0.0215), (T_HT1 + 0.021, 0.0195)], 'carbon', segs=16)
    p.lathe(AX0, AX, [(T_STEM - 0.021, 0.0205), (T_STEM + 0.021, 0.0205), (T_STEM + 0.024, 0.017)], 'carbon', segs=14)
    p.lathe(AX0, AX, [(T_STEM + 0.023, 0.006), (T_STEM + 0.027, 0.005)], 'metal', segs=6)
    # Stem and faceplate.
    s0 = axis(T_STEM)
    p.tube(s0 + STEM_DIR * 0.008, BAR_C - STEM_DIR * 0.004,
           [(0, 0.0185, 0.0185, 3.5), (0.2, 0.0175, 0.0165, 3.5), (0.75, 0.0185, 0.0165, 3.5), (1, 0.022, 0.0195, 3.5)],
           'carbon', nseg=12)
    p.lathe(BAR_C, X, [(-0.023, 0.0205), (0.023, 0.0205)], 'carbon', segs=14)
    for sx in (-0.014, 0.014):
        for sz in (-0.013, 0.013):
            q = BAR_C + STEM_DIR * 0.019 + Vector((sx, 0, 0)) + STEM_DIR.cross(X) * sz
            p.lathe(q, STEM_DIR, [(0, 0.0035), (0.004, 0.003)], 'metal', segs=6)
    # Front flat-mount caliper behind the left blade.
    leg = (axis(0.352) - HUB_F).normalized()
    back = X.cross(leg)
    if back.y > 0:
        back = -back
    c = HUB_F + leg * 0.068 + back * 0.022 + Vector((-0.036, 0, 0))
    p.tube(c - leg * 0.03, c + leg * 0.03, [(0, 0.012, 0.008, 4), (0.15, 0.015, 0.012, 4), (0.85, 0.015, 0.012, 4),
                                            (1, 0.012, 0.008, 4)], 'metal', nseg=8)
    p.tube(c + Vector((-0.012, 0, 0)), c + Vector((-0.022, 0, 0)) - back * 0.022,
           [(0, 0.006, 0.014, 3), (1, 0.005, 0.010, 3)], 'paint', nseg=6, side=leg)


# -------------------------------------------------------------------- wheels

def wheel(p, rear):
    o = Vector((0, 0, 0))
    segs = 64
    # Tyre: a slightly squashed round section.
    tyre = [(0.0131 * math.cos(math.tau * k / 10), 0.3232 + 0.0128 * math.sin(math.tau * k / 10)) for k in range(10)]
    p.lathe(o, X, tyre, 'tyre', segs=segs, loop=True)
    # Deep carbon rim with a decal on each side, twice round.
    half = [(0.0135, 0.3135), (0.0142, 0.305), (0.0138, 0.291), (0.0112, 0.277), (0.0062, 0.2678), (0, 0.2650)]
    rim = half + [(-x, r) for x, r in reversed(half[:-1])]
    decal = lambda i, k: 'accent' if i in (1, 8) and k % 32 in range(4, 13) else 'carbon'
    p.lathe(o, X, rim, 'carbon', segs=segs, loop=True, matfn=decal)
    # Hub shell, flanges and end caps.
    if rear:
        fl, fr, el, er, rotor = -0.036, 0.021, -0.0705, 0.0705, -0.0555
    else:
        fl, fr, el, er, rotor = -0.026, 0.034, -0.050, 0.050, -0.0365
    prof = [(el, 0.008), (el + 0.004, 0.0105), (fl - 0.006, 0.0105), (fl - 0.003, 0.024), (fl + 0.002, 0.024),
            (fl + 0.007, 0.013), (fr - 0.007, 0.013), (fr - 0.002, 0.024), (fr + 0.003, 0.024), (fr + 0.006, 0.0105),
            (er - 0.004, 0.0105), (er, 0.008)]
    p.lathe(o, X, prof, 'carbon', segs=14)
    # Bladed spokes, two-cross, alternating flanges.
    n = 24
    for k in range(n):
        a = math.tau * k / n
        b = a + (0.75 if (k // 2) % 2 else -0.75)
        fx = fr if k % 2 else fl
        inner = Vector((fx, math.cos(b) * 0.023, math.sin(b) * 0.023))
        outer = Vector((0, math.cos(a) * 0.267, math.sin(a) * 0.267))
        p.loft([inner, outer], [(0.0008, 0.0016)] * 2, 'metal', rect=True)
    # Brake rotor: braking band, carrier and arms.
    band = [(rotor - 0.001, 0.063), (rotor - 0.001, 0.080), (rotor + 0.001, 0.080), (rotor + 0.001, 0.063)]
    p.lathe(o, X, band, 'metal', segs=32, loop=True)
    p.lathe(o, X, [(rotor - 0.002, 0.024), (rotor + 0.002, 0.024)], 'carbon', segs=14)
    for k in range(6):
        a = math.tau * k / 6
        b = a + 0.35
        p.loft([Vector((rotor, math.cos(a) * 0.020, math.sin(a) * 0.020)),
                Vector((rotor, math.cos(b) * 0.066, math.sin(b) * 0.066))], [(0.001, 0.005), (0.001, 0.0035)],
               'metal', rect=True)


# --------------------------------------------------------------------- crank

def crank(p):
    """Around the origin; right arm along +Y."""
    o = Vector((0, 0, 0))

    def ring(x, teeth, inner):
        r = teeth * 0.0127 / math.tau
        prof = [(x - 0.0018, inner), (x - 0.0018, r), (x + 0.0018, r), (x + 0.0018, inner)]
        p.lathe(o, X, prof, 'metal', segs=teeth * 2, loop=True,
                rfn=lambda i, k, rr: rr + (0.0022 if k % 2 else -0.0016) if i in (1, 2) else rr)

    ring(CHAINLINE, 50, 0.079)
    ring(CHAINLINE - 0.007, 34, 0.052)
    # Spider: a dished centre and four arms out to the big ring.
    p.lathe(o, X, [(0.040, 0.030), (0.047, 0.036), (0.054, 0.034), (0.062, 0.024), (0.069, 0.021)], 'carbon', segs=20)
    for k in range(4):
        a = math.radians(38 + 90 * k) if k % 2 else math.radians(52 + 90 * k)
        d = Vector((0, math.cos(a), math.sin(a)))
        p.tube(Vector((0.056, 0, 0)) + d * 0.015, Vector((CHAINLINE + 0.0035, 0, 0)) + d * 0.090,
               [(0, 0.006, 0.024, 3), (0.5, 0.0045, 0.019, 3), (0.9, 0.003, 0.013, 3), (1, 0.003, 0.008, 3)],
               'carbon', nseg=10)
    p.lathe(o, X, [(-0.069, 0.019), (-0.060, 0.022), (-0.046, 0.022)], 'carbon', segs=14)
    for s in (-1, 1):
        keys = [(-0.024, 0.011), (-0.014, 0.019), (0.0, 0.021), (0.04, 0.019), (0.10, 0.0155), (0.160, 0.0135),
                (0.180, 0.0125), (0.188, 0.007)]
        pts = [Vector((s * (0.062 + 0.0045 * max(0, y) / CRANK), s * y, 0)) for y, _ in keys]
        p.loft(pts, [(0.0065, b, 3) for _, b in keys], 'carbon', nseg=10)


def pedal(p, s):
    """Around the pedal empty: axle out along X, clipless body beyond it."""
    p.lathe((0, 0, 0), X, [(s * -0.002, 0.007), (s * 0.012, 0.007), (s * 0.016, 0.0055), (s * 0.034, 0.0055)],
            'metal', segs=8)
    x = s * 0.052
    p.sweep([(x, -0.046, -0.002, 0.016, 0.004, 3), (x, -0.036, -0.001, 0.024, 0.007, 3), (x, -0.008, 0, 0.031, 0.009, 3),
             (x, 0.018, 0, 0.030, 0.008, 3), (x, 0.036, 0.001, 0.024, 0.006, 3), (x, 0.043, 0.002, 0.014, 0.004, 3)],
            'rubber', per=2, nseg=10)
    p.tube((x, -0.030, 0.008), (x, 0.030, 0.008), [(0, 0.018, 0.0015, 4), (1, 0.022, 0.0015, 4)], 'metal', nseg=8)


# --------------------------------------------------------------------- build

def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat('paint', (0.42, 0.012, 0.02), 0.3)
    mat('accent', (0.92, 0.92, 0.9), 0.35)
    mat('carbon', (0.03, 0.03, 0.035), 0.4)
    mat('tyre', (0.025, 0.025, 0.025), 0.85)
    mat('metal', (0.38, 0.39, 0.41), 0.4, 1.0)
    mat('tape', (0.05, 0.05, 0.055), 0.8)
    mat('saddle', (0.04, 0.04, 0.045), 0.6)
    mat('rubber', (0.07, 0.07, 0.075), 0.75)

    root = empty('bike', None, (0, 0, 0))
    p = Part()
    frame(p)
    meshes = [p.finish('frame', root)]

    # Steering: local +Z up the axis (a tilt back about X by 90 - head angle).
    tilt = Matrix.Rotation(math.pi / 2 - HEAD_ANGLE, 4, 'X')
    steer = empty('steer', root, axis(T_HT0), tilt)
    p = Part()
    cockpit(p)
    meshes.append(p.finish('cockpit', steer))
    wf = empty('wheelF', steer, HUB_F)
    wr = empty('wheelR', root, HUB_R)
    for name, parent, rear in (('wheelF_mesh', wf, False), ('wheelR_mesh', wr, True)):
        p = Part()
        wheel(p, rear)
        o = p.finish(name, root)
        o.parent = parent
        meshes.append(o)
    for s, n in ((-1, 'L'), (1, 'R')):
        empty('hood' + n, steer, BAR_C + Vector((s * 0.2065, 0.090, 0.024)))
        empty('drop' + n, steer, BAR_C + Vector((s * 0.2155, 0.020, -0.120)))
    ck = empty('crank', root, BB)
    p = Part()
    crank(p)
    o = p.finish('crank_mesh', root)
    o.parent = ck
    meshes.append(o)
    for s, n in ((-1, 'L'), (1, 'R')):
        e = empty('pedal' + n, ck, BB + Vector((s * 0.073, s * CRANK, 0)))
        p = Part()
        pedal(p, s)
        o = p.finish(f'pedal{n}_mesh', root)
        o.parent = e
        meshes.append(o)
    empty('saddle', root, (0, SADDLE_TOP.y - 0.0625, SADDLE_TOP.z + 0.002))
    return meshes


def export(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_materials='EXPORT',
                              export_image_format='NONE', export_normals=True, export_texcoords=False,
                              export_apply=True, use_selection=True, export_yup=True)


def report(path):
    """Re-imports the file and prints every node in three.js coordinates."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    tris = 0
    for o in sorted(bpy.context.scene.objects, key=lambda o: o.name):
        w = o.matrix_world
        t = w.translation
        line = f'{o.name:12s} parent={o.parent.name if o.parent else "-":8s} three=({t.x:+.4f}, {t.z:+.4f}, {-t.y:+.4f})'
        if o.type == 'MESH':
            o.data.calc_loop_triangles()
            n = len(o.data.loop_triangles)
            tris += n
            line += f'  {n} tris'
        if o.name == 'steer':
            u = w.to_3x3() @ Vector((0, 0, 1))      # the importer maps glTF +Y back to Blender +Z
            line += f'  up axis three=({u.x:+.4f}, {u.z:+.4f}, {-u.y:+.4f})'
        print(line)
    print(f'{tris} triangles, {os.path.getsize(path) / 1024:.0f} kB')


def preview(out):
    """Cycles JPGs of the re-imported file."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 40
    sc.render.resolution_x, sc.render.resolution_y = 1280, 900
    sc.render.image_settings.file_format = 'JPEG'
    sc.render.image_settings.quality = 88
    sc.view_settings.view_transform = 'AgX'
    world = bpy.data.worlds.new('w')
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.75, 0.8, 0.9, 1)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.5
    sun.data.angle = math.radians(3)
    sun.rotation_euler = (math.radians(52), 0, math.radians(62))
    sc.collection.objects.link(sun)
    bpy.ops.mesh.primitive_plane_add(size=30)
    bpy.context.active_object.data.materials.append(mat('ground', (0.42, 0.42, 0.42), 0.9))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    mid = Vector((0, 0, 0.52))
    bars = Vector((0, BAR_C.y, BAR_C.z))

    def orbit(target, az, el, dist):
        a, e = math.radians(az), math.radians(el)
        return target + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist

    views = {
        'side': (orbit(mid, 90, 3, 3.1), mid, 50),
        'front_three_quarter': (orbit(mid, 142, 16, 3.0), mid, 50),
        'rear_three_quarter': (orbit(mid, 38, 16, 3.0), mid, 50),
        'bars_top': (bars + Vector((0, -0.38, 0.52)), bars + Vector((0, 0.05, -0.04)), 30),
        'chase_cam': (Vector((0.5, -4.6, 1.9)), Vector((0, 0.2, 0.6)), 35),
        'drivetrain': (orbit(Vector((0.05, -0.29, 0.30)), 100, 6, 1.25), Vector((0.05, -0.29, 0.30)), 50),
        'cockpit': (orbit(bars, 125, 18, 1.0), bars + Vector((0, 0, -0.05)), 50),
        'seat': (orbit(seat(0.55), 80, 8, 0.8), seat(0.55), 50),
        'nondrive': (orbit(mid, -78, 8, 3.1), mid, 50),
    }
    os.makedirs(out, exist_ok=True)
    only = os.environ.get('BIKE_VIEWS')
    for name, (pos, target, lens) in views.items():
        if only and name not in only.split(','):
            continue
        cam.location = pos
        cam.data.lens = lens
        cam.rotation_euler = (target - pos).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(out, f'{name}.jpg')
        bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    build()
    export(OUT)
    print('wrote', OUT)
    report(OUT)
    if len(sys.argv) > 1:
        preview(sys.argv[1])

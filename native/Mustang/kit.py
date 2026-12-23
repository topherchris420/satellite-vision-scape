"""Mesh building for the Mustang: panels with real gaps, sweeps, lathes, rounded blocks, lettering."""
import math
import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

#: Finer than the game needs for the studio and for renders; set by build.py.
DETAIL = 1.0


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def to_blender(p):
    """Car space (x forward, y up, z right) to Blender's (x forward, y left, z up)."""
    p = np.asarray(p, float)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


class Mesh:
    """Triangles with their own normals."""

    def __init__(self, p=(), n=(), f=()):
        self.p = np.asarray(p, float).reshape(-1, 3)
        self.n = np.asarray(n, float).reshape(-1, 3)
        self.f = np.asarray(f, int).reshape(-1, 3)

    def __add__(self, o):
        return Mesh(np.r_[self.p, o.p], np.r_[self.n, o.n], np.r_[self.f, o.f + len(self.p)])

    def map(self, fn, normal=None):
        """Moves every point; the normals follow the local shape of the move."""
        e = 1e-4
        q = fn(self.p)
        if normal is None:
            # Carry two tangents along and take their cross product.
            a = unit(np.cross(self.n, np.where(np.abs(self.n[:, :1]) < 0.7, [[1.0, 0, 0]], [[0, 1.0, 0]])))
            b = np.cross(self.n, a)
            n = unit(np.cross(fn(self.p + a * e) - fn(self.p - a * e), fn(self.p + b * e) - fn(self.p - b * e)))
        else:
            n = unit(normal(self.n))
        m = Mesh(q, n, self.f.copy())
        # A mirroring move turns the triangles inside out.
        return m.fixed()

    def fixed(self):
        """Winds every triangle to agree with its normals."""
        if len(self.f) == 0:
            return self
        a, b, c = (self.p[self.f[:, k]] for k in range(3))
        g = np.cross(b - a, c - a)
        bad = (g * self.n[self.f].sum(1)).sum(1) < 0
        self.f[bad] = self.f[bad][:, ::-1]
        return self

    def mirror(self):
        s = np.array([1, 1, -1.0])
        return Mesh(self.p * s, self.n * s, self.f[:, ::-1])

    def move(self, d):
        return Mesh(self.p + np.asarray(d, float), self.n, self.f)

    def both(self):
        return self + self.mirror()


def merge(ms):
    out = Mesh()
    ps, ns, fs, k = [], [], [], 0
    for m in ms:
        ps.append(m.p)
        ns.append(m.n)
        fs.append(m.f + k)
        k += len(m.p)
    return Mesh(np.concatenate(ps), np.concatenate(ns), np.concatenate(fs)) if ps else out


def flat_normals(m, angle=40):
    """Normals from the shape itself, split where it turns by more than `angle`."""
    tri = m.p[m.f]
    g = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    u = unit(g)
    keys = {}
    ids = np.empty(len(m.p), int)
    for i, q in enumerate(np.round(m.p * 2e4).astype(int)):
        ids[i] = keys.setdefault(tuple(q), len(keys))
    around = [[] for _ in keys]
    for t, f in enumerate(ids[m.f]):
        for k in f:
            around[k].append(t)
    lim = math.cos(math.radians(angle))
    p, n = [], []
    for t, f in enumerate(ids[m.f]):
        for j, k in enumerate(f):
            near = np.array(around[k])
            near = near[u[near] @ u[t] > lim]
            p.append(tri[t, j])
            n.append(g[near].sum(0))
    return Mesh(p, unit(n), np.arange(len(p)).reshape(-1, 3))


# -- Outlines ----------------------------------------------------------------------
def dense(poly, step):
    out = []
    for a, b in zip(poly, np.roll(poly, -1, 0)):
        k = max(1, int(math.ceil(np.linalg.norm(b - a) / step)))
        out += [a + (b - a) * i / k for i in range(k)]
    return np.array(out)


def rounded(pts, radii, n=6):
    """Polygon with its corners rounded. `radii` is one number or one per corner."""
    pts = np.array(pts, float)
    r = np.broadcast_to(radii, len(pts))
    out = []
    for i, p in enumerate(pts):
        a, b = pts[i - 1] - p, pts[(i + 1) % len(pts)] - p
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        half = math.acos(np.clip(a @ b / (la * lb), -1, 1)) / 2
        if r[i] <= 0 or half > 1.55:
            out.append(p)
            continue
        d = min(r[i] / math.tan(half), la * 0.49, lb * 0.49)
        q0, q1 = p + a / la * d, p + b / lb * d
        for k in range(n + 1):
            t = k / n
            # A conic close to the arc.
            w = math.sin(half)
            den = (1 - t) ** 2 + 2 * w * t * (1 - t) + t * t
            out.append(((1 - t) ** 2 * q0 + 2 * w * t * (1 - t) * p + t * t * q1) / den)
    return np.array(out)


def area(poly):
    x, y = np.asarray(poly).T
    return 0.5 * np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)


def inset(poly, d):
    """Moves a dense outline inwards by d (outwards if negative)."""
    poly = np.asarray(poly, float)
    if area(poly) < 0:
        poly = poly[::-1]
    a = unit(poly - np.roll(poly, 1, 0))
    b = unit(np.roll(poly, -1, 0) - poly)
    n = np.stack([-(a + b)[:, 1], (a + b)[:, 0]], -1)
    n = unit(n)
    c = np.maximum((n * np.stack([-a[:, 1], a[:, 0]], -1)).sum(1), 0.45)
    return poly + n * (d / c)[:, None]


def within(pts, poly):
    pts = np.asarray(pts)
    x, y = pts[:, 0], pts[:, 1]
    inside = np.zeros(len(pts), bool)
    for (ax, ay), (bx, by) in zip(poly, np.roll(poly, -1, 0)):
        hit = (ay > y) != (by > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            inside ^= hit & (x < (bx - ax) * (y - ay) / (by - ay) + ax)
    return inside


def distance(pts, poly):
    pts = np.asarray(pts)
    best = np.full(len(pts), 1e9)
    for a, b in zip(poly, np.roll(poly, -1, 0)):
        d = b - a
        t = np.clip(((pts - a) @ d) / max(d @ d, 1e-18), 0, 1)
        best = np.minimum(best, np.linalg.norm(pts - a - t[:, None] * d, axis=1))
    return best


def surface(fn, uv, e=2e-4):
    uv = np.asarray(uv, float)
    p = fn(uv[:, 0], uv[:, 1])
    du = fn(uv[:, 0] + e, uv[:, 1]) - fn(uv[:, 0] - e, uv[:, 1])
    dv = fn(uv[:, 0], uv[:, 1] + e) - fn(uv[:, 0], uv[:, 1] - e)
    return p, unit(np.cross(du, dv)), unit(du), unit(dv)


def panel(fn, outline, rows, cols, out=1, holes=(), gap=0.0036, radius=0.0028, depth=0.016, step=None, scale=(1, 1), hem=True, points=None, along=None, skirt=False, into=None, bare=None, clear=None, open_=()):
    """
    A sheet-metal panel on a surface `fn(u, v)`, trimmed to an outline in (u, v), with
    its edges rolled over and turned in, so the gap beside it is a real gap.

    rows, cols: v and u lines to put points on. out: +1 if du x dv points out of the car.
    scale: metres per unit of u and v, for offsets.
    points: where to put points inside, instead of rows and cols.
    skirt: paint only the first few millimetres of the edge. The rest, which sees no light in
    a real shut line, comes back as `mesh.skirt` for a black material.
    open_: numbers of the outlines (1 is the first hole) whose sides stay paint all the way, as they can be seen.
    into: the way the sides run back, if not straight in from each point of the edge.
    bare: says of points whether the edge there goes no further than its rounding.
    along: lines of points to follow (a crease, a flare); the grid keeps clear of them.
    clear: says of (u, v) points whether the grid should leave their place to those lines.
    """
    sc = np.asarray(scale, float)
    # Halving the lines keeps every crease row, because those come in close pairs.
    step = (step or 0.012) / DETAIL
    loops = []
    for k, poly in enumerate([outline, *holes]):
        q = dense(np.asarray(poly, float) * sc, step)
        if area(q) < 0:
            q = q[::-1]
        loops.append(inset(q, (gap / 2 + radius) * (1 if k == 0 else -1)))
    keep = (np.array([(u, v) for v in rows for u in cols], float) if points is None else np.asarray(points, float))
    if clear is not None:
        keep = keep[~clear(keep)]
    keep = keep * sc
    if along is not None:
        from scipy.spatial import cKDTree
        lines = np.concatenate([np.asarray(q, float) for q in along]) * sc
        d, _ = cKDTree(lines).query(keep)
        keep = np.r_[keep[d > step * 0.55], lines]
    ok = within(keep, loops[0]) & (distance(keep, loops[0]) > step * 0.45)
    for h in loops[1:]:
        ok &= ~within(keep, h) & (distance(keep, h) > step * 0.45)
    keep = keep[ok]
    verts = np.concatenate([*loops, keep])
    edges, k = [], 0
    for q in loops:
        n = len(q)
        edges += [(k + i, k + (i + 1) % n) for i in range(n)]
        k += n
    vs, _, fs, orig, _, _ = delaunay_2d_cdt([Vector(v) for v in verts], edges, [], 1, 1e-7)
    vs = np.array([tuple(v) for v in vs])
    fs = np.array([f for f in fs if len(f) == 3])
    mid = vs[fs].mean(1)
    solid = within(mid, loops[0])
    for h in loops[1:]:
        solid &= ~within(mid, h)
    fs = fs[solid]
    p, n, du, dv = surface(fn, vs / sc)
    n = n * out
    m = Mesh(p, n, fs)
    if out < 0:
        m.f = m.f[:, ::-1]
    m.fixed()
    parts, skirts = [m], []
    if hem:
        for k, q in enumerate(loops):
            e = 1e-4
            tangent = unit(np.roll(q, -1, 0) - np.roll(q, 1, 0))
            side = np.stack([tangent[:, 1], -tangent[:, 0]], -1) * (1 if k == 0 else -1)
            b, bn, _, _ = surface(fn, q / sc)
            bn = bn * out
            o = fn(*((q + side * e) / sc).T) - b
            o = unit(o - (o * bn).sum(1, keepdims=True) * bn)
            back = -bn
            if into is not None:
                back = np.broadcast_to(unit(into), bn.shape)
                o = unit(o - (o * back).sum(1, keepdims=True) * back)
            rings_p, rings_n = [], []
            for a in np.radians([0, 30, 60, 90]):
                r = bn * math.cos(a) + o * math.sin(a)
                r = unit(r) if into is not None else r
                rings_p.append(b + (r - bn) * radius)
                rings_n.append(r)
            if bare is not None:
                parts.append(rings(rings_p, rings_n))
                stop = bare(b)
                a0, a1 = rings_p[-1], rings_p[-1] + back * (0.0030 if skirt else depth)
                walls = [parts, skirts] if skirt else [parts]
                for w, (g, h) in zip(walls, [(a0, a1), (a1, a1 + back * depth)]):
                    m = rings([g, h], [rings_n[-1]] * 2)
                    w.append(Mesh(m.p, m.n, m.f[~stop[m.f % len(q)].any(1)]))
                continue
            dark = skirt and k not in open_
            rings_p.append(rings_p[-1] + back * (0.0030 if dark else depth))
            rings_n.append(rings_n[-1])
            parts.append(rings(rings_p, rings_n))
            if dark:
                skirts.append(rings([rings_p[-1], rings_p[-1] + back * depth], [rings_n[-1]] * 2))
    m = merge(parts)
    m.skirt = merge(skirts) if skirts else None
    return m


def rings(ps, ns, closed=True):
    """Joins loops of the same length into a skin."""
    k, n = len(ps), len(ps[0])
    f = []
    for j in range(k - 1):
        for i in range(n if closed else n - 1):
            a, b = j * n + i, j * n + (i + 1) % n
            f += [(a, b, b + n), (a, b + n, a + n)]
    return Mesh(np.concatenate(ps), np.concatenate(ns), f).fixed()


def grid(fn, us, vs, out=1):
    """A plain patch of surface over a grid."""
    uv = np.array([(u, v) for v in vs for u in us], float)
    p, n, _, _ = surface(fn, uv)
    w = len(us)
    f = []
    for j in range(len(vs) - 1):
        for i in range(w - 1):
            a = j * w + i
            f += [(a, a + 1, a + w + 1), (a, a + w + 1, a + w)]
    return Mesh(p, n * out, f).fixed()


def melt(a, b, k):
    """The nearer of two distances, with the join between them filled to a radius of about k."""
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4


def blob(fn, lo, hi, step):
    """The surface where fn(points) crosses zero (negative inside), as one smooth moulding."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    size = np.ceil((hi - lo) / step).astype(int) + 1
    at = lambda i: lo + np.asarray(i, float) * step
    g = np.stack(np.meshgrid(*[np.arange(k) for k in size], indexing="ij"), -1)
    d = fn(at(g.reshape(-1, 3))).reshape(size)
    inside = d < 0
    # One point in every cell the surface passes through, joined across every edge it cuts.
    count = sum(inside[i : size[0] - 1 + i, j : size[1] - 1 + j, k : size[2] - 1 + k].astype(int) for i in (0, 1) for j in (0, 1) for k in (0, 1))
    cells = np.argwhere((count > 0) & (count < 8))
    index = np.full(size, -1)
    index[tuple(cells.T)] = np.arange(len(cells))
    p = at(cells + 0.5)
    e = step * 0.05

    def slope(q):
        return np.stack([fn(q + np.eye(3)[k] * e) - fn(q - np.eye(3)[k] * e) for k in range(3)], -1) / (2 * e)

    for _ in range(6):
        s = slope(p)
        p = p - (fn(p) / np.maximum((s * s).sum(-1), 1e-9))[:, None] * s
    f = []
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3
        one = np.eye(3, dtype=int)
        cut = np.argwhere(np.diff(inside, axis=a))
        cut = cut[(cut[:, b] > 0) & (cut[:, c] > 0)]
        q = [index[tuple((cut - one[b] * i - one[c] * j).T)] for i, j in ((0, 0), (1, 0), (1, 1), (0, 1))]
        f += [np.stack([q[0], q[1], q[2]], -1), np.stack([q[0], q[2], q[3]], -1)]
    f = np.concatenate(f)
    return Mesh(p, unit(slope(p)), f[(f >= 0).all(1)]).fixed()


def arc_steps(n):
    return max(3, int(round(n * DETAIL)))


def sweep(line, profile, closed=False, up=(0, 1, 0), shut=False, caps=True, frames=None):
    """
    Carries a profile (a, b pairs: a sideways, b along `up`) down a line.
    shut: the profile is a closed loop. Creases in the profile sharper than 30 degrees stay sharp.
    """
    line = np.asarray(line, float)
    prof = np.asarray(profile, float)
    if closed:
        d = np.roll(line, -1, 0) - np.roll(line, 1, 0)
    else:
        d = np.gradient(line, axis=0)
    d = unit(d)
    if frames is None:
        up = np.broadcast_to(np.asarray(up, float), line.shape)
        a = unit(np.cross(d, up))
        b = np.cross(a, d)
    else:
        a, b = frames
    # Split the profile at its corners.
    k = len(prof)
    seg = [(i, (i + 1) % k) for i in range(k if shut else k - 1)]
    t = unit(np.array([prof[j] - prof[i] for i, j in seg]))
    nn = np.stack([t[:, 1], -t[:, 0]], -1)
    # A round profile is smooth however few sides it has.
    bends = (t * np.roll(t, -1, 0)).sum(1)
    crease = 0.0 if shut and k > 4 and np.ptp(bends) < 1e-6 else 0.86
    parts = []
    for s, (i, j) in enumerate(seg):
        def corner(other):
            if other is None or t[s] @ t[other] < crease:
                return nn[s]
            return unit(nn[s] + nn[other])
        prev = s - 1 if (shut or s > 0) else None
        nxt = (s + 1) % len(seg) if (shut or s < len(seg) - 1) else None
        n0, n1 = corner(prev), corner(nxt)
        ps = [line + a * prof[q][0] + b * prof[q][1] for q in (i, j)]
        ns = [a * q[0] + b * q[1] for q in (n0, n1)]
        parts.append(rings(ps, ns, closed))
    m = merge(parts)
    # The profile's own direction decides which way is out: a loop's normals must point away from it.
    if shut:
        c = prof.mean(0)
        if np.mean([(prof[i] - c) @ nn[s] for s, (i, _) in enumerate(seg)]) < 0:
            m = Mesh(m.p, -m.n, m.f).fixed()
        if caps and not closed:
            for at, sg in ((0, -1), (-1, 1)):
                q = line[at] + a[at] * prof[:, :1] + b[at] * prof[:, 1:]
                m = m + fan(q, d[at] * sg)
    return m


def fan(loop, normal):
    loop = np.asarray(loop, float)
    c = loop.mean(0)
    n = len(loop)
    return Mesh(np.r_[loop, [c]], np.tile(normal, (n + 1, 1)), [(i, (i + 1) % n, n) for i in range(n)]).fixed()


def circle(r, n=12, r2=None):
    t = np.linspace(0, 2 * np.pi, arc_steps(n), endpoint=False)
    return np.stack([np.cos(t) * r, np.sin(t) * (r2 or r)], -1)


def tube(line, r, n=12, closed=False, caps=True):
    return sweep(smooth_line(line) if len(line) > 2 and not closed else line, circle(r, n), closed=closed, shut=True, caps=caps, up=(0.013, 1, 0.017))


def smooth_line(pts, per=6):
    """Catmull-Rom through the points."""
    p = np.asarray(pts, float)
    q = np.r_[[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]]
    out = []
    k = arc_steps(per)
    for i in range(1, len(q) - 2):
        for j in range(k):
            t = j / k
            out.append(0.5 * (2 * q[i] + (q[i + 1] - q[i - 1]) * t + (2 * q[i - 1] - 5 * q[i] + 4 * q[i + 1] - q[i + 2]) * t**2 + (3 * q[i] - q[i - 1] - 3 * q[i + 1] + q[i + 2]) * t**3))
    out.append(p[-1])
    return np.array(out)


def lathe(profile, axis_to=lambda r, a, h: np.stack([r * np.cos(a), h, r * np.sin(a)], -1), n=48, crease=0.86):
    """Turns a profile of (radius, height) about the axis. Corners stay sharp."""
    prof = np.asarray(profile, float)
    n = arc_steps(n)
    th = np.linspace(0, 2 * np.pi, n, endpoint=False)
    t = unit(np.diff(prof, axis=0))
    nn = np.stack([t[:, 1], -t[:, 0]], -1)
    parts = []
    for s in range(len(prof) - 1):
        n0 = nn[s] if s == 0 or t[s] @ t[s - 1] < crease else unit(nn[s] + nn[s - 1])
        n1 = nn[s] if s == len(prof) - 2 or t[s] @ t[s + 1] < crease else unit(nn[s] + nn[s + 1])
        ps = [axis_to(np.full(n, prof[q][0]), th, np.full(n, prof[q][1])) for q in (s, s + 1)]
        ns = [axis_to(np.full(n, m[0]), th, np.full(n, m[1])) for m in (n0, n1)]
        parts.append(rings(ps, ns))
    return merge(parts)


def rot(p, axis, angle):
    p = np.asarray(p, float)
    c, s = math.cos(angle), math.sin(angle)
    i, j = {"x": (1, 2), "y": (2, 0), "z": (0, 1)}[axis]
    q = p.copy()
    q[..., i] = p[..., i] * c - p[..., j] * s
    q[..., j] = p[..., i] * s + p[..., j] * c
    return q


def turn(m, axis, angle):
    return Mesh(rot(m.p, axis, angle), rot(m.n, axis, angle), m.f)


def box(c, h, r=0.004, n=3, tilt=0.0, yaw=0.0):
    """Block with rounded edges. h: half sizes. tilt about z, then yaw about y."""
    h = np.asarray(h, float)
    r = min(r, h.min() * 0.999)
    n = max(1, int(round(n * DETAIL)))
    # A cube sphere pushed out to the corners.
    t = np.tan(np.linspace(-np.pi / 4, np.pi / 4, 2 * n + 1))
    line = [(-1, a) for a in t[: n + 1]] + [(1, a) for a in t[n:]]
    parts = []
    w = len(line)
    for a in range(3):
        for s in (-1, 1):
            i, j = (a + 1) % 3, (a + 2) % 3
            q, off = np.zeros((w * w, 3)), np.zeros((w * w, 3))
            k = 0
            for sv, tv in line:
                for su, tu in line:
                    q[k, a], q[k, i], q[k, j] = s, tu, tv
                    off[k, a], off[k, i], off[k, j] = s, su, sv
                    k += 1
            nn = unit(q)
            p = off * (h - r) + nn * r
            f = []
            for y in range(w - 1):
                for x in range(w - 1):
                    b = y * w + x
                    f += [(b, b + 1, b + w + 1), (b, b + w + 1, b + w)]
            parts.append(Mesh(p, nn, f).fixed())
    m = merge(parts)
    if tilt:
        m = turn(m, "z", tilt)
    if yaw:
        m = turn(m, "y", yaw)
    return m.move(c)


# -- Blender objects ------------------------------------------------------------------
def from_object(ob):
    """The evaluated mesh of a Blender object built in car space axes, normals and all."""
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = ob.evaluated_get(dg).to_mesh()
    me.calc_loop_triangles()
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) @ np.array(ob.matrix_world)[:3, :3].T + np.array(ob.matrix_world)[:3, 3]
    li = np.empty(len(me.loop_triangles) * 3, int)
    me.loop_triangles.foreach_get("loops", li)
    vi = np.empty(len(me.loops), int)
    me.loops.foreach_get("vertex_index", vi)
    nn = np.empty(len(me.loops) * 3)
    me.corner_normals.foreach_get("vector", nn)
    nn = nn.reshape(-1, 3) @ np.linalg.inv(np.array(ob.matrix_world)[:3, :3]).T.T
    key = np.c_[vi, np.round(nn * 200).astype(int)]
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    m = Mesh(co[vi[first]], unit(nn[first]), inv.reshape(-1)[li].reshape(-1, 3))
    ob.evaluated_get(dg).to_mesh_clear()
    return m


def subdivided(verts, faces, creases=(), level=2, bevel=0.0):
    """A cage, smoothed by Blender's Catmull-Clark subdivision. `creases`: {(i, j): 0..1}."""
    me = bpy.data.meshes.new("cage")
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(f) for f in faces])
    me.validate()
    ob = bpy.data.objects.new("cage", me)
    bpy.context.collection.objects.link(ob)
    if creases:
        at = me.attributes.new("crease_edge", "FLOAT", "EDGE")
        for e in me.edges:
            k = tuple(sorted(e.vertices))
            at.data[e.index].value = creases.get(k, 0.0)
    for p in me.polygons:
        p.use_smooth = True
    s = ob.modifiers.new("s", "SUBSURF")
    s.levels = s.render_levels = max(1, level + (1 if DETAIL > 1.4 else 0))
    m = from_object(ob)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return m


_FONT = {}


def text(s, size, depth, bevel=0.0, font=None, spacing=1.0, align="CENTER", res=3):
    """Raised lettering lying in the (x right, y up) plane, facing +z."""
    cu = bpy.data.curves.new("t", "FONT")
    if font:
        cu.font = _FONT.setdefault(font, bpy.data.fonts.load(font))
    cu.body, cu.size, cu.extrude, cu.bevel_depth = s, size, depth, bevel
    cu.space_character = spacing
    cu.align_x, cu.align_y = align, "CENTER"
    cu.resolution_u = max(1, int(res * DETAIL))
    cu.bevel_resolution = 1
    ob = bpy.data.objects.new("t", cu)
    bpy.context.collection.objects.link(ob)
    m = from_object(ob)
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    return m

"""
What is etched into the two cars' number plates, drawn as an engraver would cut it: strokes with a
width at each point. The model's plate is cut from these; the game draws the same outlines.

    python marks.py ../../src/game/vehicles/mustang/plateMarks.ts
"""
import sys

import numpy as np

#: One stroke is a list of (x, y, width), y down, on a sheet 1 wide and 2 tall.
#: Geng-wu, the seventh year of the sixty-year cycle: the year of the metal horse. Read downwards.
_GENG = [
    [(0.480, 0.040, 0.066), (0.560, 0.112, 0.070)],
    [(0.200, 0.160, 0.064), (0.910, 0.160, 0.064)],
    [(0.212, 0.160, 0.064), (0.212, 0.420, 0.064), (0.202, 0.630, 0.064), (0.160, 0.800, 0.060), (0.072, 0.925, 0.050)],
    [(0.310, 0.305, 0.060), (0.800, 0.305, 0.060), (0.800, 0.612, 0.060)],
    [(0.285, 0.458, 0.060), (0.935, 0.458, 0.060)],
    [(0.310, 0.612, 0.060), (0.800, 0.612, 0.060)],
    [(0.550, 0.215, 0.062), (0.550, 0.450, 0.062), (0.540, 0.635, 0.062), (0.485, 0.770, 0.060), (0.375, 0.878, 0.056), (0.235, 0.935, 0.048)],
    [(0.580, 0.640, 0.054), (0.670, 0.765, 0.060), (0.785, 0.862, 0.060), (0.915, 0.922, 0.050)],
]
_WU = [
    [(0.330, 0.065, 0.066), (0.268, 0.225, 0.064), (0.175, 0.365, 0.060), (0.062, 0.475, 0.050)],
    [(0.290, 0.252, 0.064), (0.880, 0.252, 0.064)],
    [(0.085, 0.542, 0.066), (0.935, 0.542, 0.066)],
    [(0.516, 0.252, 0.068), (0.516, 0.945, 0.068)],
]


def _swept(stroke, n=6):
    """A stroke of four points or more is a sweep of the hand, not a run of straight cuts."""
    if len(stroke) < 4:
        return stroke
    q = np.array(stroke, float)
    e = np.r_[[2 * q[0] - q[1]], q, [2 * q[-1] - q[-2]]]
    out = []
    for a, b, c, d in zip(e, e[1:], e[2:], e[3:]):
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return [tuple(x) for x in [*out, q[-1]]]


def _arc(cx, cy, r, a, b, w, n=48, tip=None):
    """Part of a circle, thinning over its last tenth at the ends named in `tip`."""
    t = np.radians(np.linspace(a, b, n))
    k = np.linspace(0, 1, n)
    wide = np.full(n, float(w))
    for end in tip or ():
        d = k if end == 0 else 1 - k
        wide *= 0.30 + 0.70 * np.clip(d / 0.16, 0, 1) ** 0.7
    return list(zip(cx + r * np.cos(t), cy + r * np.sin(t), wide))


def _monad():
    """The sun and its centre under a crescent moon, over a cross, on two arcs. Drawn in the sketch's own pixels."""
    s = [
        _arc(114.5, 141.5, 87.0, 0, 360, 13.0, 97),
        _arc(113.5, 10.6, 89.4, 171, 7, 13.0, 61, (0, 1)),
        _arc(114.5, 142.0, 4.8, 0, 360, 9.8, 25),
        [(114.5, 228, 15.0), (114.5, 380, 14.5), (113.5, 397, 11.0), (112.5, 412, 2.0)],
        [(31.5, 280, 13.0), (198.0, 280, 13.0)],
        [(28.5, 397, 4.0), (34, 387, 8.5), (47, 376.5, 10.5), (62, 370.5, 10.5), (78, 371.0, 10.5), (93, 378.5, 10.5), (104, 389, 9.5), (112.5, 408, 3.0)],
        [(198.5, 397, 4.0), (191, 387, 8.5), (178.5, 376.5, 10.5), (163, 371, 10.5), (147, 372.0, 10.5), (132, 379.5, 10.5), (121.5, 390, 9.5), (112.5, 408, 3.0)],
    ]
    k = 1.90 / 390
    return [[(0.5 + (x - 114.5) * k, 1.0 + (y - 219.0) * k, w * k) for x, y, w in q] for q in s]


MARKS = {
    "gengwu": [_swept(q) for q in _GENG] + [_swept([(x, y + 1, w) for x, y, w in q]) for q in _WU],
    "monad": [q if len(q) > 40 else _swept(q, 3) if len(q) == 8 else q for q in _monad()],
}


def ribbon(stroke, cap=5):
    """The outline of one stroke, with round ends."""
    q = np.array(stroke, float)
    p, r = q[:, :2], q[:, 2] / 2
    if np.linalg.norm(p[0] - p[-1]) < 1e-9:
        # A closed ring: two loops, joined by a slit nobody can see.
        d = np.roll(p[:-1], -1, 0) - np.roll(p[:-1], 1, 0)
        n = np.stack([d[:, 1], -d[:, 0]], -1) / np.linalg.norm(d, axis=1)[:, None]
        a, b = p[:-1] + n * r[:-1, None], p[:-1] - n * r[:-1, None]
        return np.r_[a, a[:1], b[:1], b[::-1]]
    left, right = [], []
    seg = np.diff(p, axis=0)
    seg /= np.linalg.norm(seg, axis=1)[:, None]
    for i in range(len(p)):
        a, b = seg[max(i - 1, 0)], seg[min(i, len(seg) - 1)]
        m = a + b
        m /= np.linalg.norm(m)
        n = np.array([m[1], -m[0]]) * r[i] / max(m @ a, 0.6)
        left.append(p[i] + n)
        right.append(p[i] - n)

    def end(c, d, r):
        """Half a circle round the tip, from the right of the way it points to the left."""
        n = np.array([d[1], -d[0]])
        return [c + r * (np.cos(t) * n + np.sin(t) * d) for t in np.linspace(0, np.pi, cap + 2)[1:-1]]

    return np.array(left + end(p[-1], seg[-1], r[-1]) + right[::-1] + end(p[0], -seg[0], r[0]))


def cut(name, height, half_w, half_h):
    """
    A flat plate, (x right, y up), with the mark sunk into it: triangles of its face, triangles of the
    grooves' floor, the points, and the grooves' edges as (from, to) with the floor on the left.
    """
    from kit import within
    from mathutils import Vector
    from mathutils.geometry import delaunay_2d_cdt

    k = height / 2
    loops = [(r - [0.5, 1.0]) * [k, -k] for r in map(ribbon, MARKS[name])]
    box = np.array([(-half_w, -half_h), (half_w, -half_h), (half_w, half_h), (-half_w, half_h)])
    pts, edges, n = [], [], 0
    for q in [box, *loops]:
        pts.append(q)
        edges += [(n + i, n + (i + 1) % len(q)) for i in range(len(q))]
        n += len(q)
    vs, _, fs, *_ = delaunay_2d_cdt([Vector(v) for v in np.concatenate(pts)], edges, [], 0, 1e-7)
    vs, fs = np.array([tuple(v) for v in vs]), np.array([f for f in fs if len(f) == 3])
    a, b, c = (vs[fs[:, i]] for i in range(3))
    turn = (b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]
    fs = np.where(turn[:, None] < 0, fs[:, ::-1], fs)[np.abs(turn) > 1e-13]
    mid = vs[fs].mean(1)
    sunk = np.any([within(mid, q) for q in loops], 0)
    seen = {(int(f[i]), int(f[(i + 1) % 3])) for f in fs[~sunk] for i in range(3)}
    rim = [(int(f[i]), int(f[(i + 1) % 3])) for f in fs[sunk] for i in range(3) if (int(f[(i + 1) % 3]), int(f[i])) in seen]
    return vs, fs[~sunk], fs[sunk], np.array(rim)


def outlines(name):
    """The strokes as one SVG path, on a sheet 100 wide and 200 tall."""
    return "".join("M" + "L".join(f"{x * 100:.1f} {y * 100:.1f}" for x, y in ribbon(q)) + "Z" for q in MARKS[name])


def main():
    rows = "\n".join(f"  {k}:\n    {outlines(k)!r},".replace("'", '"') for k in MARKS)
    text = (
        "/**\n * What is etched into the Mustangs' number plates, as outlines on a sheet 100 wide and 200 tall.\n"
        " * Written by native/Mustang/marks.py, which cuts the same strokes into the Blender model. Fill with\n"
        ' * the "nonzero" rule: strokes cross.\n */\n// prettier-ignore\nexport const PLATE_MARKS = {\n' + rows + "\n} as const;\n\n"
        "export type PlateMark = keyof typeof PLATE_MARKS;\n"
    )
    with open(sys.argv[1], "w", encoding="utf-8") as fh:
        fh.write(text)


if __name__ == "__main__":
    main()

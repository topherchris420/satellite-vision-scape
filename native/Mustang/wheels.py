"""A 15 inch five-spoke alloy with its star-shaped cap, tyre and disc, centred on the hub, outside facing +z."""
import numpy as np
from kit import *

#: Where the wheels stand: axles, half the track, rolling radius.
FRONT_X, REAR_X, TRACK = 1.310, -1.263, 0.757

L = np.linspace
R, W = 0.327, 0.209
BOLD = "/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf"
FIFTH = 2 * np.pi / 5


def spoke_frame(x, y):
    """Radius, and distance to the side of the nearest spoke's middle line."""
    r = np.hypot(x, y)
    a = (np.arctan2(y, x) - np.pi / 2 + FIFTH / 2) % FIFTH - FIFTH / 2
    return r, r * np.sin(a)


_crown = np.array([(0.0, 0.0690), (0.050, 0.0688), (0.078, 0.0680), (0.100, 0.0695), (0.125, 0.0735), (0.145, 0.0768), (0.160, 0.0780), (0.168, 0.0768), (0.1735, 0.0735), (0.1775, 0.0680), (0.1805, 0.0610), (0.186, 0.0570)])


def spoke_height(x, y):
    """Spokes with a full, rounded back, sinking into the hub at one end and the rim at the other."""
    r, across = spoke_frame(x, y)
    top = sum(w * np.interp(np.abs(r + t * 0.006), _crown[:, 0], _crown[:, 1]) for t, w in ((-1, 0.25), (0, 0.5), (1, 0.25)))
    a = np.abs(across) / 0.0295
    round_ = 0.0185 * (1 - np.exp(-(a**2.7)))
    # Blunt noses: the ends round off sooner towards their corners.
    nose = 0.010 * np.clip((r - 0.150) / 0.022, 0, 1) ** 2 * np.clip(a, 0, 1.2) ** 2
    on = np.clip((r - 0.070) / 0.030, 0, 1)
    on = on * on * (3 - 2 * on)
    return np.maximum(top - on * (round_ + nose), 0.0500)


def star(r0, a):
    """The cap's outline: a lobe over each spoke."""
    c = np.cos(5 * (a - np.pi / 2))
    return r0 + 0.0086 * c - 0.0012 * np.cos(10 * (a - np.pi / 2))


def alloy():
    out = []
    n = arc_steps(110)
    to = lambda r, a, h: np.stack([r * np.cos(a), r * np.sin(a), h], -1)
    rim = [(0.1862 * np.cos(t), 0.1862 * np.sin(t)) for t in L(0, 2 * np.pi, n, False)]
    holes = []
    for k in range(5):
        c = np.pi / 2 + FIFTH / 2 + k * FIFTH
        half = lambda r, w: FIFTH / 2 - np.arcsin(w / r)
        p = lambda r, q: (r * np.cos(c + q), r * np.sin(c + q))
        far = half(0.1765, 0.0318)
        arc = [p(0.1765, q) for q in L(-far, far, 11)]
        pts = [p(0.0995, -half(0.0995, 0.0335))] + arc + [p(0.0995, half(0.0995, 0.0335))]
        holes.append(rounded(pts, [0.0235, 0.012] + [0] * 9 + [0.012, 0.0235], 9))
    a = L(0, 2 * np.pi, arc_steps(100), False)
    hub = np.stack([star(0.0683, a) * np.cos(a), star(0.0683, a) * np.sin(a)], -1)
    fn = lambda x, y: np.stack([x, y, spoke_height(x, y)], -1)
    pts = []
    for k in range(5):
        c = np.pi / 2 + k * FIFTH
        for r in np.r_[L(0.084, 0.150, arc_steps(11)), L(0.155, 0.184, arc_steps(9))]:
            for w in np.r_[0, L(0.0045, 0.030, arc_steps(7)), 0.036, 0.043, 0.050]:
                for s in (1, -1) if w else (1,):
                    if w / r < np.sin(FIFTH / 2) and r > star(0.0683, 0) - 0.002:
                        q = c + s * np.arcsin(w / r)
                        pts.append((r * np.cos(q), r * np.sin(q)))
    out.append(("alloy", panel(fn, rim, None, None, holes=holes + [hub], gap=0, radius=0.0055, depth=0.034, step=0.0070, points=pts)))
    # The rim: thin lip, a fine groove, a sloping band and the step down behind the spokes.
    lip = [(0.1845, 0.0550), (0.1855, 0.0640), (0.1868, 0.0745), (0.1880, 0.0800), (0.1905, 0.0835), (0.1950, 0.0858), (0.1972, 0.0862), (0.1980, 0.0850), (0.1990, 0.0852), (0.1998, 0.0880), (0.2015, 0.0900), (0.2040, 0.0905), (0.2060, 0.0893), (0.2068, 0.0868), (0.2055, 0.0840)]
    out.append(("alloy", face(lathe(lip, to, n=arc_steps(120)), lambda p: p * [-0.2, -0.2, 1])))
    barrel = [(0.1850, 0.0600), (0.1835, 0.0400), (0.1790, 0.0150), (0.1770, -0.0100), (0.1780, -0.0600), (0.1900, -0.0820), (0.2040, -0.0880)]
    out.append(("alloy", face(lathe(barrel, to, n=60), lambda p: p * [-1, -1, 0])))
    # Cap: a shallow dome with five lobes, the mark in its middle raised by the thickness of a coin.
    a = L(0, 2 * np.pi, arc_steps(140) + 1)
    rows, nor = [], []
    edge = star(0.0676, a)
    dome = lambda k: 0.0775 - 0.0052 * k**2.4
    for k, dz in [(q, 0.0) for q in np.r_[0.0001, 0.25, 0.45, 0.62, 0.76, 0.87, 0.94]] + [(0.968, -0.0004), (0.985, -0.0014), (0.996, -0.0030), (1.0, -0.0050), (1.0, -0.0140)]:
        # Round in the middle, a star at the edge.
        r = k * (edge * k**1.2 + 0.0676 * (1 - k**1.2))
        rows.append(np.stack([r * np.cos(a), r * np.sin(a), np.full_like(a, dome(k) + dz)], -1))
    P = np.array(rows)
    d1 = np.empty_like(P)
    d1[:, 1:-1] = P[:, 2:] - P[:, :-2]
    d1[:, 0] = d1[:, -1] = P[:, 1] - P[:, -2]
    nn = unit(np.cross(np.gradient(P, axis=0), d1))
    nn *= np.where((nn * (P * [1, 1, 0] + [0, 0, 0.03])).sum(-1, keepdims=True) < 0, -1, 1)
    nn[0] = [0, 0, 1]
    out.append(("alloy", rings(list(P), list(nn), False)))
    import lamps
    h = lamps.horse(0.040, 0.0016)
    m = h.map(lambda p: np.stack([p[:, 0], p[:, 1], dome(np.hypot(p[:, 0], p[:, 1]) / 0.0676) - 0.0002 + p[:, 2]], -1)) if h.n[:, 2].mean() > -0.5 else h
    out.append(("alloy", m))
    # Dark behind: the hub, the valve, a balance weight clipped to the lip.
    out.append(("void", box((0, 0, 0.0), (0.078, 0.078, 0.030), 0.02, 2)))
    q = np.pi / 2 + FIFTH / 2 + 0.24
    out.append(("rubber", tube([to(0.1800, q, 0.050), to(0.1770, q, 0.066), to(0.1720, q, 0.083)], 0.0043, 10)))
    out.append(("black", tube([to(0.1722, q, 0.082), to(0.1700, q, 0.0895)], 0.0050, 10)))
    t = L(-0.055, 0.055, 9) + 0.95
    line = to(np.full(9, 0.1957), t, np.full(9, 0.0885))
    out.append(("steel", sweep(line, rounded([(-0.0045, -0.003), (0.0042, -0.003), (0.0042, 0.0030), (-0.0045, 0.0022)], 0.0012, 2), shut=True, frames=(to(np.ones(9), t, np.zeros(9)), np.tile([0, 0, 1.0], (9, 1))))))
    return out


def face(m, away):
    """Turns the normals to the side `away` points to."""
    d = away(m.p)
    s = np.sign((m.n * d).sum(1))
    # A lathe strip is consistent, so one vote settles it.
    if s.sum() < 0:
        m = Mesh(m.p, -m.n, m.f)
    return m.fixed()


def tyre():
    to = lambda r, a, h: np.stack([r * np.cos(a), r * np.sin(a), h], -1)
    side = [(0.2030, 0.0800), (0.2062, 0.0852), (0.2100, 0.0880), (0.2165, 0.0893), (0.2200, 0.0905), (0.2225, 0.0932), (0.2320, 0.0982), (0.2450, 0.1020), (0.2600, 0.1040), (0.2740, 0.1036), (0.2860, 0.1012), (0.2905, 0.1012), (0.2922, 0.0992), (0.3020, 0.0940), (0.3095, 0.0888)]
    # The profile runs so that each wall faces away from the tyre.
    parts = [lathe([(r, s * z) for r, z in side[::-s]], to, n=arc_steps(110), crease=0.95) for s in (1, -1)]
    # Tread, cut into blocks. Around: 64 pitches; across: four straight grooves.
    crown = lambda z: 0.3270 - 0.0012 * (np.abs(z) / 0.06) ** 2 - 0.0165 * np.clip((np.abs(z) - 0.0655) / 0.0235, 0, 1) ** 1.8
    gd = 0.0072
    zs = [(-0.0888, 0), (-0.0815, 0), (-0.0730, 0), (-0.0650, 0), (-0.0565, 0)]
    for c, w in ((-0.0490, 0.0050), (-0.0170, 0.0046)):
        zs += [(c - w, 0), (c - w + 0.0014, 1), (c + w - 0.0014, 1), (c + w, 0)]
        if c < -0.03:
            zs += [(-0.033, 0)]
    zs = zs + [(0.0, 0)] + [(-z, d) for z, d in zs[::-1]]
    N = 64
    sub = [(0.0, 0), (0.80, 0), (0.83, 1), (0.97, 1)]
    th, cut = [], []
    for k in range(N):
        for f, c in sub:
            th.append((k + f) / N * 2 * np.pi)
            cut.append(c)
    th, cut = np.array(th), np.array(cut)
    ps = []
    for z, d in zs:
        # Slots slant across the shoulders; the centre rib is nearly solid.
        slant = 0.055 * np.sign(z) * np.clip(np.abs(z) - 0.02, 0, 1) / 0.077
        depth = np.where(cut > 0, 0.0055 if abs(z) > 0.055 else (0.0030 if abs(z) > 0.02 else 0.0008), 0.0)
        depth = np.maximum(depth, gd * d)
        r = crown(z) - depth
        a = th + slant
        ps.append(np.stack([r * np.cos(a), r * np.sin(a), np.full_like(a, z)], -1))
    n = len(th)
    f = []
    for j in range(len(ps) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            f += [(a, b, b + n), (a, b + n, a + n)]
    q = np.concatenate(ps)
    m = Mesh(q, unit(q * [1, 1, 0.3]), f).fixed()
    m = flat_normals(m, 32)
    parts.append(m)
    # Raised lettering and a rib round the outer wall.
    def wall(p, r0):
        r = r0 + p[:, 1]
        a = np.pi / 2 - p[:, 0] / r0
        z = np.interp(r, [q[0] for q in side], [q[1] for q in side])
        return np.stack([r * np.cos(a), r * np.sin(a), z + p[:, 2]], -1)
    words = (("FOX RADIAL", 0.026, 0.0), ("P205/65R15", 0.017, np.pi), ("TUBELESS", 0.009, 1.9), ("RADIAL", 0.009, -1.75))
    for s, size, at in words:
        t = text(s, size, 0.0006, 0.0, BOLD, spacing=1.12, res=1)
        t = Mesh(t.p + [0, 0, 0.0004], t.n, t.f)
        parts.append(turn(t.map(lambda p: wall(p, 0.2560)), "z", at))
    return [("tyre", merge(parts))]


def brake():
    to = lambda r, a, h: np.stack([r * np.cos(a), r * np.sin(a), h], -1)
    prof = [(0.075, 0.032), (0.082, 0.030), (0.084, 0.016), (0.140, 0.016), (0.1415, 0.0145), (0.1415, 0.008), (0.136, 0.006), (0.136, 0.000), (0.1415, -0.002), (0.1415, -0.008), (0.084, -0.008)]
    m = lathe(prof, to, n=60)
    return [("disc", face(m, lambda p: p * [0.3, 0.3, 0] + [0, 0, 0.1]))]


def build():
    """One wheel. The left ones are the same turned round."""
    # The disc sits behind the spokes, well inside the barrel.
    return [(mat, 0, m) for mat, m in alloy() + tyre() + brake()]


def calipers():
    out = []
    for x in (FRONT_X, REAR_X):
        for s in (1, -1):
            t = L(-0.42, 0.42, 9) + (np.pi - 0.35)
            line = np.stack([x + 0.128 * np.cos(t), 0.327 + 0.128 * np.sin(t), np.full_like(t, s * (TRACK + 0.004))], -1)
            n = np.stack([np.cos(t), np.sin(t), 0 * t], -1)
            z = np.tile([0, 0, 1.0], (9, 1))
            out.append(("steel", -1, sweep(line, rounded([(-0.030, -0.030), (0.026, -0.030), (0.026, 0.030), (-0.030, 0.030)], 0.008, 3), shut=True, frames=(n, z))))
    return out

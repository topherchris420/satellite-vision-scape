"""Everything bolted to the bodywork: windscreen, soft top, mirrors, spoiler, badges, exhaust, underside."""
import numpy as np
import surf as S
import body as B
from kit import *

L = np.linspace
BODY, LEFT, RIGHT = -1, 7, 8
BOLD = "/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf"
WIDE = "/usr/share/fonts/opentype/inter/Inter-SemiBold.otf"


def shift(c, i, d):
    c = np.array(c, float)
    c[..., i] += d
    return c


# -- Windscreen -------------------------------------------------------------------
def screen(t, h, out=0.0):
    """t from side to side (-1..1), h from the cowl (0) to the header (1)."""
    t, h = np.broadcast_arrays(np.asarray(t, float), np.asarray(h, float))
    q = np.abs(t)
    a = np.stack([0.868 - 0.140 * q**2.3, 0.962 - 0.057 * q**2, 0.768 * t], -1)
    b = np.stack([0.180 - 0.107 * q**2.3, 1.347 - 0.030 * q**2.6, 0.552 * t], -1)
    p = a + (b - a) * h[..., None]
    n = np.array([0.491, 0.871, 0.0])
    bow = 0.014 * 4 * h * (1 - h)
    # Turns round to face the side at the pillars.
    d = np.stack([n[0] * (1 - 0.25 * q**3), n[1] * (1 - 0.25 * q**3), 0.55 * np.sign(t) * q**3], -1)
    return p + n * bow[..., None] + unit(d) * out


SC = (0.66, 0.785)


#: The rear edge of the painted pillar, where the door glass closes: (x, height, z) from the belt to the roof.
_P = np.array([(0.880, 0.690, 0.7930), (0.904, 0.667, 0.7870), (0.980, 0.560, 0.7530), (1.069, 0.394, 0.7080), (1.159, 0.227, 0.6580), (1.210, 0.112, 0.6260), (1.246, 0.028, 0.6030)])


def pillar(y):
    y = np.asarray(y, float)
    fx, fz = S.spline(list(zip(_P[:, 0], _P[:, 1]))), S.spline(list(zip(_P[:, 0], _P[:, 2])))
    return np.stack([fx(y), y, fz(y)], -1)


def header(z):
    """The front edge of the cloth, across the top of the windscreen and down to the pillar's end."""
    z = np.abs(np.asarray(z, float))
    x = S.spline([(0.0, 0.153), (0.20, 0.147), (0.38, 0.114), (0.47, 0.084), (0.53, 0.060), (0.572, 0.043), (0.603, 0.028)])(z)
    w = np.array([S.roof_w(a, b) for a, b in zip(np.atleast_1d(x), np.atleast_1d(z))])
    return S.roof(np.atleast_1d(x), w)


def frame():
    """The painted frame: one pressing from the header down both pillars, turned round to meet the door glass."""
    n1, n2, n3 = arc_steps(26), arc_steps(20), arc_steps(40)
    # Matching stations along three lines: the glass opening, the front corner and the rear edge.
    a = np.linspace(0, 1, n2 + 2)[1:-1] * np.pi / 2
    inner = np.r_[np.c_[L(0, 0.868, n1), np.full(n1, 0.935)], np.c_[0.868 + 0.0655 * np.sin(a), 0.873 + 0.062 * np.cos(a)], np.c_[L(0.9335, 0.950, n3), L(0.873, -0.02, n3)]]
    edge = np.r_[np.c_[L(0, 0.900, n1), np.full(n1, 1.0)], np.c_[0.900 + 0.100 * np.sin(a), 0.905 + 0.095 * np.cos(a)], np.c_[np.ones(n3), L(0.905, -0.03, n3)]]
    I, E = (screen(q[:, 0], q[:, 1], 0.004) for q in (inner, edge))
    z = np.r_[L(0, 0.480, n1), L(0.480, 0.603, n2 + 2)[1:-1]]
    y = 1.246 - (1.246 - 0.882) * L(0, 1, n3)
    R = np.concatenate([header(z), pillar(y)])
    R[: n1 + n2, 1] += 0.0015
    out_ = E - I
    gap = np.linalg.norm(R - E, axis=1, keepdims=True)
    ctrl = E + unit(out_) * gap * 0.46
    rows = [I + (E - I) * k for k in (0.0, 0.35, 0.7, 0.9)]
    rows += [(1 - t) ** 2 * E + 2 * t * (1 - t) * ctrl + t * t * R for t in L(0, 1, arc_steps(11))]
    P = np.array(rows)
    along = np.gradient(P, axis=1)
    n = unit(np.cross(along, np.gradient(P, axis=0)))
    n *= np.where((n * [0.4, 0.7, 0.6]).sum(-1, keepdims=True) < 0, -1, 1)
    # At the centre line both halves must agree.
    k = np.clip(L(0, n1 - 1, n1) / 3, 0, 1)
    n[:, :n1, 2] *= k
    n = unit(n)
    # Folded edges, front and back.
    d0, d1 = unit(P[0] - P[1]), unit(P[-1] - P[-2])
    lip = lambda p, d, m, r: [(p + d * r * np.sin(b) - m * r * (1 - np.cos(b)), unit(m * np.cos(b) + d * np.sin(b))) for b in L(0.3, np.pi / 2, 4)]
    A, B_ = lip(P[0], d0, n[0], 0.0045), lip(P[-1], d1, n[-1], 0.0040)
    A = [(A[-1][0] - n[0] * 0.012, A[-1][1])] + A[::-1]
    B_ = B_ + [(B_[-1][0] - n[-1] * 0.016, B_[-1][1])]
    ps = [p for p, _ in A] + list(P) + [p for p, _ in B_]
    ns = [m for _, m in A] + list(n) + [m for _, m in B_]
    out = [("paint", BODY, rings(ps, ns, False).both())]
    # Lining behind it, and the rubber the door glass closes against.
    k = 0
    q = [P[r][k:] - n[r][k:] * 0.019 for r in range(len(P))]
    # Round the back edge too and up under the top, so that no bare metal shows from the seats.
    q += [P[-1][k:] - n[-1][k:] * 0.024 + d1[k:] * 0.013, P[-1][k:] - n[-1][k:] * 0.001 + d1[k:] * 0.017]
    m = [-n[r][k:] for r in range(len(P))]
    out.append(("black", BODY, rings(q, m + [d1[k:]] * 2, False).both()))
    # A second, plain sheet against the metal: no daylight through a seam.
    s = list(range(0, len(P), 3)) + ([] if (len(P) - 1) % 3 == 0 else [len(P) - 1])
    out.append(("black", BODY, rings([P[r][k:] - n[r][k:] * 0.004 for r in s], [m[r] for r in s], False).both()))
    p, m, d = P[-1][n1 + 4 :], n[-1][n1 + 4 :], d1[n1 + 4 :]
    prof = rounded([(-0.030, -0.012), (0.011, -0.012), (0.0155, -0.018), (0.0165, -0.034), (-0.030, -0.036)], [0.001, 0.003, 0.005, 0.008, 0.004], 4)
    out.append(("rubber", BODY, sweep(p, prof, shut=True, frames=(d, m)).both()))
    return out


def windscreen():
    out = []
    add = lambda mat, m: out.append((mat, BODY, m))
    ts, hs = L(-0.98, 0.98, arc_steps(34)), L(0.02, 0.98, arc_steps(18))
    whole = rounded([(-1, -0.03), (1, -0.03), (1, 1), (-1, 1)], [0, 0, 0.07, 0.07], 8)
    glass = rounded([(-0.930, 0.030), (0.930, 0.030), (0.915, 0.915), (-0.915, 0.915)], [0.03, 0.03, 0.06, 0.06], 8)
    seal = rounded([(-0.948, 0.010), (0.948, 0.010), (0.933, 0.935), (-0.933, 0.935)], [0.03, 0.03, 0.07, 0.07], 8)
    sgn = lambda o: (lambda t, h: screen(t, h, o))
    kw = dict(scale=SC, step=0.02)
    up = 1 if surface(sgn(0), np.array([[0.0, 0.5]]))[1][0][1] > 0 else -1
    out += frame()
    add("rubber", panel(sgn(0.0065), seal, hs, ts, up, holes=[glass], gap=0, radius=0.002, depth=0.012, **kw))
    add("glass", panel(sgn(0.002), glass, L(0.02, 0.98, arc_steps(40)), L(-0.98, 0.98, arc_steps(72)), up, gap=-0.004, hem=False, **kw))
    # The cabin side: a black moulding all round, with the seal the side windows close on.
    inner = rounded([(-0.90, 0.04), (0.90, 0.04), (0.885, 0.895), (-0.885, 0.895)], [0.03, 0.03, 0.06, 0.06], 8)
    m = panel(sgn(-0.030), whole, hs, ts, -up, holes=[inner], gap=0, radius=0.010, depth=0.020, **kw)
    add("black", m)
    t = L(-0.95, 0.95, arc_steps(30))
    p = screen(t, np.full_like(t, 0.985), -0.024)
    q = screen(t, np.full_like(t, 0.90), -0.024)
    add("rubber", sweep(p, [(0.016, -0.014), (0.021, -0.004), (0.021, 0.010), (0.014, 0.019), (-0.004, 0.021), (-0.022, 0.018), (-0.026, 0.004), (-0.026, -0.012)], shut=True, frames=(unit(p - q), unit(screen(t, np.full_like(t, 0.985), -0.034) - p))))
    # Header latches, mirror and visors.
    for s in (1, -1):
        add("black", box(screen(np.array(s * 0.62), np.array(1.03), -0.052), (0.020, 0.005, 0.017), 0.004, 2, tilt=-0.35))
        # The visors are folded up, flat against the top behind the header.
        v = lambda a, b, s=s: cloth(-0.034)(0.098 - 0.130 * np.asarray(b), s * (0.055 + 0.385 * np.asarray(a)))
        pad = rounded([(0, 0), (1, 0), (1, 1), (0, 1)], [0.10, 0.16, 0.10, 0.06], 6)
        o = 1 if surface(v, np.array([[0.5, 0.5]]))[1][0][1] > 0 else -1
        for k in (1, -1):
            f = lambda a, b, k=k: v(a, b) + np.array([0.0, 1.0, 0]) * 0.007 * k
            add("boot", panel(f, pad, L(0.1, 0.9, 5), L(0.05, 0.95, 9), o * k, gap=0, radius=0.007, depth=0.0, scale=(0.42, 0.138), step=0.03))
    c = screen(np.array(0.0), np.array(0.80), -0.085)
    f = lambda a, b: np.stack([c[0] + 0.0 * a - 0.10 * b, c[1] + b, a], -1)
    o = rounded([(-0.125, -0.026), (0.125, -0.026), (0.118, 0.030), (-0.118, 0.030)], 0.020, 6)
    add("black", panel(f, o, L(-0.02, 0.02, 3), L(-0.11, 0.11, 7), 1 if surface(f, np.zeros((1, 2)))[1][0][0] > 0 else -1, gap=0, radius=0.014, depth=0.006, step=0.02))
    add("mirror", panel(lambda a, b: f(a, b) - [0.0085, 0, 0], inset(dense(o, 0.01), 0.004), L(-0.02, 0.02, 3), L(-0.11, 0.11, 7), -1 if surface(f, np.zeros((1, 2)))[1][0][0] > 0 else 1, gap=0, hem=False, step=0.02))
    add("black", tube([c + [0.004, 0.005, 0], c + [0.030, 0.035, 0], screen(np.array(0.0), np.array(0.89), -0.012)], 0.006, 8))
    return out


def cowl():
    """The black panel between bonnet and glass, and the wipers."""
    out = []
    edge = S.path([(0.985, 0.700), (0.968, 0.602), (0.953, 0.572), (0.926, 0.540), (0.905, 0.500), (0.900, 0.450), (0.906, 0.380), (0.916, 0.250), (0.921, 0.120), (0.922, 0.0)])
    e = edge(L(0, 1, 200))[::-1]

    def f(z, k):
        z = np.asarray(z, float)
        g = screen(z / 0.770, np.zeros_like(z) + 0.012, -0.008)
        x = np.interp(np.abs(z), e[:, 1], e[:, 0]) + 0.012
        y = np.array([np.interp(-0.0, [0], [S.hood(*B.hood_uv(min(a, 0.98), min(b, 0.61)))[1]]) for a, b in zip(x, np.abs(z))]) - 0.014
        # Outside the bonnet it runs down to the wing.
        side_ = S.smooth((np.abs(z) - 0.600) / 0.06)
        x = x * (1 - side_) + 0.800 * side_
        y = y * (1 - side_) + 0.902 * side_
        front = np.stack([np.maximum(x, g[..., 0] + 0.012), y, z], -1)
        p = g + (front - g) * np.asarray(k)[..., None]
        p[..., 1] -= 0.007 * np.sin(np.pi * np.clip(k, 0, 1))
        return p

    zs, ks = L(-0.735, 0.735, arc_steps(56)), L(-0.05, 1.05, 8)
    P = np.array([f(zs, np.full_like(zs, k)) for k in ks])
    n = unit(np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0)))
    n *= np.where(n[..., 1:2] < 0, -1, 1)
    out.append(("black", BODY, rings(list(P), list(n), False)))
    bars = []
    for k in L(0.30, 0.80, 6):
        for z0, z1 in ((-0.47, -0.26), (-0.23, -0.02), (0.02, 0.23), (0.26, 0.47)):
            z = L(z0, z1, 6)
            bars.append(sweep(f(z, np.full(6, k)) + [0, 0.0022, 0], [(-0.004, -0.004), (0.004, -0.003), (0.003, 0.003), (-0.0025, 0.004)], shut=True, up=(0, 1, 0)))
    out.append(("black", BODY, merge(bars)))
    # Both arms are pivoted to the right as the driver sees it and park along the glass.
    for z0, zt in ((-0.600, -0.330), (0.030, 0.300)):
        piv = f(np.array([z0]), np.array([0.52]))[0] + [0, 0.012, 0]
        out.append(("black", BODY, lathe([(0.0001, 0.020), (0.011, 0.018), (0.013, 0.010), (0.013, -0.01)], n=16).move(piv)))
        tip = screen(np.array(zt / 0.72), np.array(0.092), 0.030)
        knee = piv + (tip - piv) * 0.28 + [0, 0.018, 0]
        out.append(("black", BODY, sweep(smooth_line([piv + [0, 0.010, 0], knee, tip]), [(-0.007, -0.002), (0.007, -0.002), (0.005, 0.0045), (-0.005, 0.0045)], shut=True)))
        zz = L(zt - 0.25, zt + 0.25, arc_steps(20))
        w = lambda o: screen(zz / 0.745, np.interp(zz, [zt - 0.25, zt + 0.25], [0.058, 0.100]), o)
        out.append(("rubber", BODY, sweep(w(0.010), [(-0.0035, -0.007), (0.0035, -0.007), (0.0022, 0.004), (-0.0022, 0.004)], shut=True, up=(0.5, 0.85, 0))))
        out.append(("black", BODY, sweep(w(0.018), [(-0.0045, -0.003), (0.0045, -0.003), (0.003, 0.005), (-0.003, 0.005)], shut=True, up=(0.5, 0.85, 0))))
    return out


# -- Belt line ---------------------------------------------------------------------
def belt():
    """The black mouldings: one along each door, one round the base of the roof."""
    out = []
    prof = [(0.0055, -0.010), (0.0085, -0.004), (0.0080, 0.005), (0.0035, 0.0135), (-0.004, 0.0170), (-0.013, 0.0165), (-0.020, 0.011), (-0.022, 0.0), (-0.022, -0.030), (-0.002, -0.030)]
    x = L(0.664, -0.628, arc_steps(34))
    p = np.stack([x, S.gap_y(x), S.gap_z(x)], -1)
    d = np.gradient(p, axis=0)
    a = unit(np.stack([-d[:, 2], 0 * x, d[:, 0]], -1))
    a *= np.sign(a[:, 2:])
    m = sweep(p, prof, shut=True, frames=(a, np.tile([0, 1.0, 0], (len(x), 1))))

    def thin(q):
        """Under the mirror it is only the thin lip of its seal."""
        k = 1 - 0.72 * S.smooth((q[:, 0] - 0.36) / 0.10)
        y, z = S.gap_y(q[:, 0]), S.gap_z(q[:, 0])
        return np.stack([q[:, 0], np.where(q[:, 1] > y, y + (q[:, 1] - y) * k, q[:, 1]), np.where(q[:, 2] > z, z + (q[:, 2] - z) * k, q[:, 2])], -1)

    m = m.map(thin)
    out += [("rubber", RIGHT, m), ("rubber", LEFT, m.mirror())]
    # Along both quarters and across behind the window, in one piece.
    x = np.r_[L(-0.636, -1.32, arc_steps(22)), L(-1.35, -1.56, arc_steps(22))]
    r = np.stack([x, S.belt_y(x), S.belt_z(x)], -1)
    z = L(float(r[-1, 2]), 0, arc_steps(16) + 1)[1:]
    xx = L(-1.56, -1.672, 300)
    x = np.interp(-z, -S.belt_z(xx), xx)
    half = np.r_[r, np.stack([x, S.belt_y(x), z], -1)]
    # Evened out into one flowing line.
    k = np.unique(np.r_[np.arange(0, len(r), 4), np.arange(len(r) + 1, len(half) - 1, 4), 0, len(half) - 1])
    k = np.array([i for i in k if i == len(half) - 1 or np.linalg.norm(half[i] - half[-1]) > 0.06])
    even = S.path([tuple(q) for q in np.r_[half[k], half[k][-2:-1] * [1, 1, -1]]])
    reach = L(0, 1, 600)
    line = even(reach)
    half = line[: int(np.argmin(np.abs(line[:, 2]))) + 1]
    half = np.array([np.interp(L(0, len(half) - 1, arc_steps(64)), np.arange(len(half)), half[:, i]) for i in range(3)]).T
    half[-1, 2] = 0
    full = np.r_[half, half[-2::-1] * [1, 1, -1]]
    d = unit(np.gradient(full, axis=0))
    up = np.tile([0, 1.0, 0], (len(full), 1))
    a = unit(np.cross(up, d))
    a *= np.where((a * (full - [-1.0, 1.0, 0])).sum(1, keepdims=True) < 0, -1, 1)
    low = np.interp(full[:, 0], [-1.672, -1.60, -1.50, -1.37, -0.64], [-0.016, -0.018, -0.022, -0.019, -0.018])
    wide = np.interp(full[:, 0], [-1.672, -1.56, -1.40, -0.64], [0.024, 0.024, 0.0155, 0.0095])
    # The strip stands on the paint and leans in to the cloth.
    prof = [(1.00, 1.55), (1.16, 0.80), (1.02, 0.10), (0.62, -0.38), (0.10, -0.52), (-0.55, -0.30), (-0.95, 0.40), (-0.95, 1.60)]
    ps = [full + a * (wide * u)[:, None] + up * (low * v)[:, None] for u, v in prof]
    out.append(("rubber", BODY, loft(ps)))
    return out


def loft(ps, shut=False):
    """A smooth skin through lines of equal length, seen from outside their middle."""
    P = np.array(ps)
    if shut:
        d2 = np.roll(P, -1, 0) - np.roll(P, 1, 0)
    else:
        d2 = np.gradient(P, axis=0)
    n = unit(np.cross(np.gradient(P, axis=1), d2))
    c = P.mean(0)
    if (n * (P - c)).sum() < 0:
        n = -n
    k = list(range(len(P))) + ([0] if shut else [])
    return rings([P[i] for i in k], [n[i] for i in k], False)


# -- Soft top ------------------------------------------------------------------------------
#: The cloth's lower edge above the door, and the arch over the quarter window: (x, height).
EAVE = [(0.030, 1.2500), (-0.064, 1.2690), (-0.160, 1.2770), (-0.300, 1.2800), (-0.460, 1.2765), (-0.600, 1.2680)]
ARCHED = [(-0.600, 1.2680), (-0.673, 1.2520), (-0.730, 1.2270), (-0.781, 1.1940), (-0.860, 1.1270), (-0.925, 1.0640), (-0.978, 0.9980)]
#: The rear window: half its outline, (x, z), from the middle of its top edge round to the bottom.
PANE = [(-1.112, 0.0), (-1.115, 0.150), (-1.121, 0.280), (-1.131, 0.380), (-1.147, 0.450), (-1.178, 0.498), (-1.225, 0.526), (-1.290, 0.542), (-1.360, 0.5490), (-1.428, 0.5530), (-1.4400, 0.5440), (-1.453, 0.480), (-1.464, 0.390), (-1.472, 0.270), (-1.477, 0.140), (-1.478, 0.0)]


#: Where the last bow ends at the shoulder, (x, w).
KNUCKLE = (-1.060, 0.405)


def on_roof(pts, by="z"):
    """(x, w) on the cloth from (x, z) or (x, height)."""
    f = S.roof_w if by == "z" else S.roof_at
    return [(float(x), float(f(x, q))) for x, q in pts]


def cloth(out=0.0):
    """The cloth's surface, stood off by `out`, with the slack a stretched top has."""
    def fn(x, w):
        x, w = np.broadcast_arrays(np.asarray(x, float), np.asarray(w, float))
        e = 1e-3
        p = S.roof(x, w)
        n = unit(np.cross(S.roof(x + e, w) - S.roof(x - e, w), S.roof(x, w + e) - S.roof(x, w - e)))
        n = n * np.where((n * np.stack([0 * x, np.ones_like(x), 0.6 * np.sign(w)], -1)).sum(-1, keepdims=True) < 0, -1, 1)
        a = np.abs(w)
        # Behind the second bow the shoulder is drawn hollow, up to a knuckle where the last bow ends;
        # from that a soft crease runs down to the belt.
        t = np.clip((x - S.BOWS[1]) / (KNUCKLE[0] - S.BOWS[1]), 0, 1)
        hollow = -0.0085 * np.sin(np.pi * t) ** 1.5 * np.exp(-(((a - 0.420) / 0.085) ** 2))
        hollow -= 0.0035 * np.sin(np.pi * np.clip((x - S.BOWS[0]) / (S.BOWS[1] - S.BOWS[0]), 0, 1)) ** 1.5 * np.exp(-(((a - 0.430) / 0.075) ** 2))
        low = np.clip((a - KNUCKLE[1]) / 0.55, 0, 1)
        line = KNUCKLE[0] - 0.060 * low
        knuckle = 0.0095 * np.exp(-(((x - KNUCKLE[0]) / 0.060) ** 2) - ((a - KNUCKLE[1]) / 0.060) ** 2)
        crease = 0.0070 * np.exp(-(((x - line) / (0.032 + 0.080 * low)) ** 2)) * S.smooth((a - KNUCKLE[1]) / 0.06) * (1 - low) ** 0.8
        # One faint pull runs forward from the knuckle towards the quarter window.
        far = np.clip((x - KNUCKLE[0] - 0.02) / 0.17, 0, 1)
        pull = -0.0030 * np.exp(-(((a - 0.440 - 0.30 * far) / 0.022) ** 2)) * np.sin(np.pi * far) ** 1.2
        return p + n * (out + hollow + knuckle + crease + pull)[..., None]
    return fn


def glazing(edge, inside, axis, powers, step=0.018):
    """
    One smooth sheet of glass through a rim that belongs to the cloth. Glass has no folds,
    so its shape is a low polynomial fitted to the rim and the middle, not the cloth itself.
    edge, inside: points in space. axis: the coordinate the other two decide.
    """
    a, b = [k for k in range(3) if k != axis]
    q = np.r_[edge, edge, inside]
    mid, size = q.mean(0), np.ptp(q, 0)
    basis = lambda u, v: np.stack([((u - mid[a]) / size[a]) ** i * ((v - mid[b]) / size[b]) ** j for i, j in powers], -1)
    c, *_ = np.linalg.lstsq(basis(q[:, a], q[:, b]), q[:, axis], rcond=None)

    def fn(u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        o = [None] * 3
        o[a], o[b], o[axis] = u, v, basis(u, v) @ c
        return np.stack(o, -1)

    uv = edge[:, [a, b]]
    lo, hi = uv.min(0), uv.max(0)
    n = [max(4, arc_steps(int(np.ceil((hi[k] - lo[k]) / step)))) for k in range(2)]
    way = np.eye(3)[axis] * (1 if axis == 1 else np.sign(mid[axis]))
    up = 1 if (surface(fn, uv.mean(0)[None])[1][0] * way).sum() > 0 else -1
    return panel(fn, uv, L(lo[1], hi[1], n[1]), L(lo[0], hi[0], n[0]), up, gap=0, radius=0, hem=False, step=step)


def soft_top():
    out = []
    add = lambda mat, m: out.append((mat, BODY, m))
    eave, arch = B.curve(on_roof(EAVE, "y"), 40), B.curve(on_roof(ARCHED, "y"), 44)
    h = header(L(0, 0.603, 30))
    front = [(float(x) + 0.004, float(S.roof_w(x + 0.004, z))) for x, z in h[:-2, [0, 2]]]
    foot = [(x, 1.0) for x in np.r_[L(-1.00, -1.50, 14), L(-1.53, -1.655, 24)]]
    half = front + eave[0 if front[-1][0] > eave[0][0] + 0.004 else 1 :] + arch[1:] + foot + [(-1.657, w) for w in L(0.95, 0, 20)]
    whole = half + [(x, -w) for x, w in half[::-1][1:-1]]
    pane = on_roof(B.curve(PANE[:10], 40) + B.curve(PANE[10:], 26))
    pane = pane + [(x, -w) for x, w in pane[::-1][1:-1]]
    ws = np.unique(np.r_[L(-0.55, 0.55, 25), L(0.57, 0.985, 26), -L(0.57, 0.985, 26)])
    near = [b + d for b in S.BOWS[:2] for d in (-0.036, -0.024, -0.015, -0.008, 0.0, 0.008, 0.015, 0.024, 0.036)]
    xs = np.r_[np.arange(0.18, -0.96, -0.028), np.arange(-0.965, -1.60, -0.018), np.arange(-1.605, -1.655, -0.009)]
    xs = np.sort(np.r_[near, [x for x in xs if min(abs(x - b) for b in S.BOWS[:2]) > 0.046]])[::-1]
    up = 1 if surface(cloth(), np.array([[-0.4, 0.2]]))[1][0][1] > 0 else -1
    add("vinyl", panel(cloth(), whole, ws, xs, up, holes=[pane], gap=0.0, radius=0.0045, depth=0.006, step=0.013))
    # The lining, dark, a finger's breadth inside.
    lining = lambda x, w: cloth(-0.020)(x, w)
    add("boot", panel(lining, whole, ws[::2], xs[::2], -up, holes=[pane], gap=0.0, hem=False, step=0.03))
    g = cloth(-0.0060)
    q = np.array(pane)
    c = q.mean(0)
    even = [(i, j) for i in range(4) for j in (0, 2, 4, 6) if i + j / 2 <= 4]
    add("glass", glazing(g(q[:, 0], q[:, 1]), np.concatenate([g(*(c + (q - c) * k).T) for k in (0.75, 0.5, 0.25)]), 1, even))
    # A black line of adhesive shows all round the glass.
    rim = np.array(pane)
    p = cloth(-0.0035)(rim[:, 0], rim[:, 1])
    add("rubber", sweep(p, circle(0.0042, 6), closed=True, shut=True, up=(0.02, 1, 0.01)))

    def seam(pts, r=0.0016, lift=0.0008):
        q = np.array(B.curve(pts, arc_steps(60)))
        add("vinyl", sweep(cloth(lift)(q[:, 0], q[:, 1]), circle(r, 6), shut=True, up=(0.02, 1, 0.01)).both())

    # Welded seams: along the shoulders to the knuckles, from there to the window, and a flat strip over each bow.
    seam([(0.078, 0.410), (-0.05, 0.416), (S.BOWS[0], 0.412), (-0.28, 0.419), (-0.40, 0.422), (-0.52, 0.416), (S.BOWS[1], 0.402), (-0.72, 0.413), (-0.84, 0.424), (-0.95, 0.421), (-1.020, 0.411), KNUCKLE])
    seam([KNUCKLE, (-1.066, 0.385), (-1.068, 0.340), (-1.066, 0.260), (-1.064, 0.130), (-1.064, 0.0)], 0.0013)
    for x, end in ((S.BOWS[0], 0.475), (S.BOWS[1], 0.455)):
        q = L(-end, end, arc_steps(70))
        xx = np.full_like(q, x) - 0.040 * S.smooth((np.abs(q) - 0.26) / 0.20)
        add("vinyl", sweep(cloth(0.0002)(xx, q), rounded([(-0.0085, -0.0010), (0.0085, -0.0010), (0.0078, 0.0011), (-0.0078, 0.0011)], 0.0005, 2), shut=True, up=(0.02, 1, 0.01)))
    # A second skin round the window, as the pane is sewn into its own frame of cloth.
    rim2 = inset(dense(np.array(pane), 0.02), -0.0085)
    k = np.argmin(rim2[:, 0])
    q = np.roll(rim2, -k, 0)
    add("vinyl", sweep(cloth(0.0008)(q[:, 0], q[:, 1]), circle(0.0030, 8), closed=True, shut=True, up=(0.02, 1, 0.01)))

    # Black weather seals under the edge.
    e = np.array(eave + arch[1:])
    p = cloth(-0.009)(e[:, 0], np.minimum(e[:, 1], 0.999))
    lower = cloth(-0.009)(e[:, 0], np.minimum(e[:, 1] + 0.02, 1.02))
    d = unit(np.gradient(p, axis=0))
    down = lower - p
    down = unit(down - d * (down * d).sum(1, keepdims=True))
    m = unit(np.cross(d, down))
    m *= np.where(m[:, 2:] < 0, -1, 1)
    add("rubber", sweep(p, rounded([(-0.006, -0.010), (0.024, -0.010), (0.0255, 0.004), (0.012, 0.0075), (-0.006, 0.0070)], [0.002, 0.004, 0.005, 0.01, 0.002], 3), shut=True, frames=(down, m)).both())
    # The post between door and quarter glass, and the quarter glass itself.
    y = L(0.955, 1.242, 12)
    w = np.array([S.roof_at(-0.640, q) for q in y])
    p = cloth(-0.013)(np.full(12, -0.640), w)
    add("rubber", sweep(p, rounded([(-0.019, -0.008), (0.019, -0.008), (0.016, 0.009), (-0.016, 0.009)], 0.004, 3), shut=True, up=(0, 0.3, 1.0)).both())
    lower = [(x, 0.999) for x in L(-0.985, -0.650, 10)]
    g = arch + lower + [(-0.650, 0.9), (-0.650, arch[8][1])]
    g = [q for q in arch if q[0] < -0.655] + lower
    q, f = np.array(g), cloth(-0.0125)
    q = dense(q, 0.012)
    c = q.mean(0)
    add("glass", glazing(f(q[:, 0], q[:, 1]), np.concatenate([f(*(c + (q - c) * k).T) for k in (0.7, 0.35)]), 2, [(i, j) for i in range(3) for j in range(4) if i + j <= 3]).both())
    # The first bow and the header rail, seen from inside.
    for x, r in zip(S.BOWS, (0.011, 0.013, 0.013)):
        q = L(-0.60, 0.60, arc_steps(30))
        add("black", sweep(cloth(-0.034)(np.full_like(q, x), q), rounded([(-r * 1.3, -r * 0.5), (r * 1.3, -r * 0.5), (r * 1.3, r * 0.5), (-r * 1.3, r * 0.5)], 0.003, 2), shut=True, up=(0, 1, 0.01)))
    return out


def _pod(p):
    """Door mirror housing: a flattened dome behind the glass that runs down into a broad foot on the door."""
    x, y, z = p.T

    def egg(c, r, k=2.0):
        q = np.abs(np.stack([(x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]], -1))
        m = np.maximum((q**k).sum(-1), 1e-9) ** (1 / k)
        # Close to a true distance near the surface.
        g = np.linalg.norm(q ** (k - 1) / np.array(r) / m[:, None] ** (k - 1), axis=-1)
        return (m - 1) / np.maximum(g, 1e-6)

    # The outer end droops a little.
    y = y + 0.10 * np.maximum(z - 0.90, 0)
    dome = egg((0.358, 0.968, 0.900), (0.084, 0.0635, 0.0890), 2.25)
    # Inboard it narrows to a fin that lies along the plate and thins out towards its front corner.
    face = np.interp(p[:, 1], [0.904, 0.98, 1.075], [0.792, 0.760, 0.718])
    fin = egg((0.430, 0.9270, 0.768), (0.190, 0.0385, 0.0430), 2.0)
    neck = egg((0.406, 0.9370, 0.822), (0.060, 0.0400, 0.0620), 2.2)
    d = melt(melt(fin, neck, 0.055), dome, 0.055)
    # The plate that fills the corner of the window, up along the pillar.
    flat = p[:, :2]
    edge = distance(flat, PLATE) * np.where(within(flat, PLATE), -1, 1)
    plate = -melt(-edge, -np.maximum(z - face, face - 0.014 - z), 0.006)
    d = melt(d, plate, 0.026)
    # Flat underneath, where it stands on the door, and cut square for the glass with a rounded rim.
    d = -melt(-d, p[:, 1] - 0.8985, 0.004)
    return -melt(-d, x - 0.3370, 0.016)


PLATE = np.array([(0.362, 0.890), (0.675, 0.890), (0.557, 0.981), (0.404, 1.065), (0.369, 1.070)])


def mirrors():
    """Black door mirrors, each one moulding from its glass to the plate at the front corner of the window."""
    fine = 0.0056 / min(DETAIL, 1.4) if DETAIL > 0.7 else 0.0105
    pod = blob(_pod, (0.325, 0.880, 0.690), (0.690, 1.085, 1.000), fine)
    out = [("black", RIGHT, pod), ("black", LEFT, pod.mirror())]
    # Glass, aimed a little inwards, sunk in its rim.
    f = lambda z, y: np.stack([0.3362 - 0.02 * (z - 0.90) + 0.0 * y, y, z], -1)
    t = L(0, 2 * np.pi, 48, False)
    c, s_ = np.cos(t), np.sin(t)
    o = np.stack([0.8985 + 0.0775 * np.sign(c) * np.abs(c) ** 0.86, 0.9655 + 0.0525 * np.sign(s_) * np.abs(s_) ** 0.88 - 0.05 * (0.0775 * c)], -1)
    n = 1 if surface(f, np.array([[0.90, 0.97]]))[1][0][0] < 0 else -1
    g = panel(f, o, L(0.92, 1.02, 6), L(0.825, 0.97, 8), n, gap=0, radius=0.0015, depth=0.003, step=0.008)
    rim = np.stack([np.full(len(o), 0.3368), o[:, 1], o[:, 0]], -1)
    ring = sweep(rim, circle(0.0024, 8), closed=True, shut=True, up=(1, 0, 0))
    out += [("mirror", RIGHT, g), ("mirror", LEFT, g.mirror()), ("black", RIGHT, ring), ("black", LEFT, ring.mirror())]
    return out


# -- Lettering -----------------------------------------------------------------------
def on_side(m, x0, y0, s, z=0.0):
    """Lays flat lettering (x right, y up, facing +z) on the body side s."""
    def f(p):
        x = x0 - p[:, 0] * -1 if s > 0 else x0 - p[:, 0]
        q = S.side(x, S.side_v(x, y0 + p[:, 1]))
        q[:, 2] += p[:, 2] + z
        return q * [1, 1, s]
    return Mesh(m.p, m.n, m.f).map(f)


def badges():
    out = []
    add = lambda mat, m, o=BODY: out.append((mat, o, m))
    import lamps
    # Behind each front wheel: a small running horse over three upright bars.
    for s in (1, -1):
        h = lamps.horse(0.074, 0.0022)
        if s > 0:
            h = h.map(lambda p: p * [-1, 1, 1])
        add("chrome", on_side(h, 0.835, 0.668, s, 0.0030))
        for k, mat in ((-1, "tail_red"), (0, "white"), (1, "badge")):
            b = box((0.0088 * k, 0.0, 0.0), (0.0040, 0.0275, 0.0016), 0.0008, 1)
            add(mat, on_side(b, 0.835, 0.667, s, 0.0006))
    # The boot lock beside the plate.
    y, z = 0.8290, 0.2150
    x = float(S.deck(B.deck_s(y=y, t=z / 0.70), z / 0.70)[0]) + 0.036 * float(S.smooth((0.291 - z) / 0.112))
    # It sits square on the slope there.
    lie = lambda m: turn(m, "y", -0.40).move((x, y, z))
    add("chrome", lie(turn(lathe([(0.0001, 0.001), (0.006, 0.0012), (0.0066, 0.0030), (0.0126, 0.0036), (0.0148, 0.0015), (0.0148, -0.012)], n=30), "z", np.pi / 2)))
    add("void", lie(box((-0.0015, 0, 0), (0.001, 0.0048, 0.0011), 0.0005, 1)))
    # Pressed into the rear bumper: a film over the paint, thinner than the paint is, that is lit as a
    # hollow would be. Its slopes keep their place and lean the other way.
    t = text("MUSTANG", 0.050, 0.0004, 0.0019, WIDE, spacing=1.14, res=3)
    k = np.array([0.534 / np.ptp(t.p[:, 0]), 0.0370 / np.ptp(t.p[:, 1]), 0.30])
    t = Mesh(t.p * k, unit(t.n / k), t.f)
    t.p[:, 1] -= (t.p[:, 1].max() + t.p[:, 1].min()) / 2
    flat = lambda n: unit(np.stack([-1.15 * n[:, 0], -1.15 * n[:, 1], np.maximum(n[:, 2], 0.55)], -1))
    front = t.n[:, 2] > -0.05
    t = Mesh(t.p, np.where(front[:, None], flat(t.n), t.n), t.f[front[t.f].all(1)])
    out.append(("paint", BODY, _pressed_in(t, 0.5085)))
    return out


def _on_deck(p, z0, y0):
    z = z0 + p[:, 0]
    s = L(0.45, 1, 700)
    q = S.deck(s[None, :], (np.abs(z) / 0.703)[:, None])
    i = np.argmin(np.abs(q[..., 1] - (y0 + p[:, 1])[:, None]), 1)
    # Between samples, so letters stay smooth.
    i = np.clip(i, 1, len(s) - 2)
    a, b = q[np.arange(len(z)), i - 1], q[np.arange(len(z)), i + 1]
    t = ((y0 + p[:, 1]) - a[:, 1]) / (b[:, 1] - a[:, 1])
    c = a + (b - a) * t[:, None]
    d = unit(b - a)
    n = np.stack([d[:, 1], -d[:, 0], 0 * z], -1)
    n *= -np.sign(n[:, :1])
    return np.stack([c[:, 0], c[:, 1], z], -1) + n * p[:, 2:]


def _pressed_in(t, y0):
    """Lays lettering on the rear bumper, its normals turned with the surface."""
    q = Mesh(_on_bumper(t.p, False, y0), t.n, t.f)
    e = 1e-3
    base = t.p * [1, 1, 0]
    a = unit(_on_bumper(base + [e, 0, 0], False, y0) - _on_bumper(base, False, y0))
    b = unit(_on_bumper(base + [0, e, 0], False, y0) - _on_bumper(base, False, y0))
    c = np.cross(a, b)
    q.n = unit(a * t.n[:, :1] + b * t.n[:, 1:2] + c * t.n[:, 2:])
    # Triangles run the way the surface faces.
    p0, p1, p2 = (q.p[q.f[:, i]] for i in range(3))
    wrong = (np.cross(p1 - p0, p2 - p0) * c[q.f[:, 0]]).sum(1) < 0
    q.f = np.where(wrong[:, None], q.f[:, ::-1], q.f)
    return q


_BUMP = {}


def _on_bumper(p, front, y0):
    if front not in _BUMP:
        u, v = L(0, 0.35, 60), L(0, 1, 500)
        fn = S.bumper(front)
        _BUMP[front] = u, fn(u[:, None], v[None, :])
    u, g = _BUMP[front]
    # Column profiles x(y) by z; the profile is single-valued over the lettering.
    z = p[:, 0] * (-1 if front else 1)
    y = y0 + p[:, 1]
    keep = slice(60, 460)
    cols = np.array([np.interp(y, g[i, keep, 1][::-1], g[i, keep, 0][::-1]) for i in range(len(u))])
    zc = g[:, 250, 2]
    az = np.abs(z)
    i = np.clip(np.searchsorted(zc, az) - 1, 0, len(zc) - 2)
    t = (az - zc[i]) / (zc[i + 1] - zc[i])
    x = cols[i, np.arange(len(y))] * (1 - t) + cols[i + 1, np.arange(len(y))] * t
    return np.stack([x + (1 if front else -1) * p[:, 2], y, z], -1)


# -- Spoiler, aerial ----------------------------------------------------------------------
#: Half the wing: z, leading and trailing edge, height of the underside, thickness.
WING = [(0.000, -1.905, -2.090, 1.0750, 0.0500), (0.150, -1.903, -2.088, 1.0745, 0.0498), (0.300, -1.896, -2.081, 1.0730, 0.0490), (0.420, -1.885, -2.070, 1.0700, 0.0478), (0.520, -1.870, -2.050, 1.0650, 0.0465), (0.610, -1.850, -2.018, 1.0580, 0.0445), (0.690, -1.829, -1.975, 1.0490, 0.0415), (0.745, -1.814, -1.938, 1.0415, 0.0385), (0.806, -1.800, -1.895, 1.0335, 0.0345)]


def spoiler():
    tab = np.array(WING)
    fs = [S.spline(list(zip(tab[:, 0], tab[:, k]))) for k in range(1, 5)]
    # The ends are rounded off like a fingertip.
    end, tip0 = float(tab[-1, 0]), 0.748
    bend = np.sin(L(0, np.arcsin(0.990), arc_steps(12)))
    zc = np.r_[L(0, 1, arc_steps(26)) ** 0.85 * tip0, tip0 + (end - tip0) * bend[1:]]
    round_ = np.sqrt(np.clip(1 - np.clip((zc - tip0) / (end - tip0), 0, 1) ** 2, 0, 1))
    # Round the section, from the trailing edge over the top to the nose and back underneath: (chord, thickness).
    prof = S.path([(1.000, 0.42), (0.988, 0.72), (0.950, 0.93), (0.88, 1.00), (0.75, 0.99), (0.55, 0.91), (0.35, 0.76), (0.18, 0.57), (0.06, 0.38), (0.0, 0.16), (0.03, 0.02), (0.12, -0.02), (0.35, 0.00), (0.60, 0.00), (0.85, 0.00), (0.965, 0.03), (0.994, 0.17), (1.000, 0.42)])
    q = prof(L(0, 1, arc_steps(34)))
    q[-1] = q[0]
    lines = []
    for c, h in q:
        a, b, y, t = (f(zc) for f in fs)
        m = a * 0.52 + b * 0.48
        a, b, y, t = m + (a - m) * round_, m + (b - m) * round_, y + t * (1 - round_) * 0.48, t * round_
        lines.append(np.stack([a + (b - a) * c, y + t * h, zc], -1))
    P = np.array(lines)
    full = np.concatenate([P[:, ::-1] * [1, 1, -1], P[:, 1:]], 1)
    d2 = np.empty_like(full)
    d2[1:-1] = full[2:] - full[:-2]
    d2[0] = d2[-1] = full[1] - full[-2]
    n = unit(np.cross(np.gradient(full, axis=1), d2))
    if (n * (full - full.mean(0))).sum() < 0:
        n = -n
    m = rings(list(full), list(n), False)
    tip = P[:, -1]
    m = m + fan(tip[:-1], (0.25, 0, 1.0)) + fan(tip[:-1] * [1, 1, -1], (0.25, 0, -1.0))
    # Two feet, growing out of the wing and splaying forward down to the lid.
    foot = S.path([(-2.052, 0.516), (-2.052, 0.545), (-2.022, 0.568), (-1.965, 0.580), (-1.915, 0.580), (-1.880, 0.570), (-1.866, 0.552), (-1.874, 0.532), (-1.905, 0.517), (-1.955, 0.509), (-2.010, 0.504), (-2.042, 0.504), (-2.052, 0.516)])
    base = foot(L(0, 1, arc_steps(56)))
    base[-1] = base[0]
    c = base.mean(0)
    ps = []
    for t in np.r_[L(0, 0.35, 4), L(0.45, 1, 7)]:
        out_ = unit(base - c)
        side_ = S.smooth((out_[:, 1:] + 0.2) / 0.9)
        flare = 0.006 * (1 - t) ** 6 + (0.010 + 0.050 * side_) * t**2.8
        at = base + out_ * flare * [0.35, 1.0]
        y0 = _deck_y(at[:, 0], at[:, 1]) - 0.001
        y1 = fs[2](at[:, 1]) + 0.010
        ps.append(np.stack([at[:, 0], y0 + (y1 - y0) * t, at[:, 1]], -1))
    P = np.array(ps)
    d1 = np.empty_like(P)
    d1[:, 1:-1] = P[:, 2:] - P[:, :-2]
    d1[:, 0] = d1[:, -1] = P[:, 1] - P[:, -2]
    n = unit(np.cross(d1, np.gradient(P, axis=0)))
    if (n * (P - P.mean((0, 1)))).sum() < 0:
        n = -n
    f = rings(list(P), list(n), False)
    # A hair-line of shadow where it stands on the lid.
    g = np.stack([base[:, 0], _deck_y(base[:, 0], base[:, 1]) + 0.0005, base[:, 1]], -1)
    return [("paint", BODY, m), ("paint", BODY, f.both()), ("rubber", BODY, tube(g + unit(np.c_[base[:, 0] - c[0], 0 * base[:, 0], base[:, 1] - c[1]]) * 0.0095, 0.0011, 6).both())]


def _deck_y(x, z):
    t = np.abs(z) / 0.703
    s = L(0, 0.75, 400)
    q = S.deck(s[None, :], np.minimum(t, 1.0)[:, None])
    return np.array([np.interp(-xx, -row[:, 0], row[:, 1]) for xx, row in zip(np.broadcast_to(x, t.shape), q)])


def aerial():
    b = np.array([0.840, 0.893, 0.0])
    b[2] = S.side(0.840, S.side_v(0.840, 0.893))[2] - 0.004
    m = lathe([(0.0001, 0.028), (0.006, 0.026), (0.0085, 0.016), (0.015, 0.008), (0.021, 0.0035), (0.022, -0.01)], n=20).move(b)
    rod = sweep(np.array([b + [0, 0.02, 0], b + [-0.004, 0.42, 0.001], b + [-0.011, 0.80, 0.002]]), circle(0.0014, 8), shut=True, up=(1, 0, 0))
    tip = lathe([(0.0001, 0.005), (0.0028, 0.003), (0.0028, -0.003), (0.0001, -0.005)], n=8).move(b + [-0.011, 0.80, 0.002])
    return [("black", BODY, m), ("chrome", BODY, rod + tip)]


# -- Underneath -----------------------------------------------------------------------------
def underside():
    out = []
    add = lambda mat, m: out.append((mat, BODY, m))
    # Dark skins a little way inside the panels, so gaps look into shadow.
    add("void", grid(lambda s, t: S.hood(s, t) - np.array([0.030, 0.026, 0]), L(0.16, 0.86, 14), L(-1.03, 1.03, 15), -1))
    add("void", grid(lambda s, t: S.deck(s, t) - np.array([-0.018, 0.024, 0]), L(0.06, 0.55, 14), L(-1.03, 1.03, 13), 1))
    for lo, hi in ((-0.80, 0.84), ):
        x, y = L(lo, hi, 24), L(0.24, 0.70, 10)
        P = np.array([np.stack([x, np.full_like(x, q), S.side_z(x, q) - 0.050], -1) for q in y])
        add("void", rings(list(P), [np.tile([0, 0, 1.0], (24, 1))] * 10, False).both())
    # Wheel wells, following the openings.
    for path_, inner, sill in ((S.FRONT_ARCH, 0.42, -1), (S.REAR_ARCH, 0.46, 1)):
        ring_ = np.array(B.ring(path_, 0.004, 0.25))
        mid = np.array([ring_[:, 0].mean(), 0.33])
        # It stops at the sill, which has an end of its own.
        ring_ = ring_[(ring_[:, 1] > 0.294) | ((ring_[:, 0] - mid[0]) * sill < 0)]
        zs = S.side_z(ring_[:, 0], np.minimum(ring_[:, 1], 0.70)) - 0.006
        big = mid + (ring_ - mid) * 1.045
        ps = [np.c_[ring_, zs], np.c_[big, zs - 0.045]]
        if sill > 0:
            # Behind, the cabin comes out over the tyre: the well steps down close round the tread.
            tight = mid + unit(ring_ - mid) * 0.347
            ps += [np.c_[big, np.full(len(big), 0.706)], np.c_[tight, np.full(len(big), 0.704)]]
            big = tight
        ps.append(np.c_[big, np.full(len(big), inner)])
        n = unit(np.c_[mid - ring_, 0 * zs])
        add("void", rings(ps, [n] * len(ps), False).both())
        wall = Mesh(np.r_[ps[-1], [[*mid, inner]]], np.tile([0, 0, 1.0], (len(big) + 1, 1)), [(i, i + 1, len(big)) for i in range(len(big) - 1)]).fixed()
        add("void", wall.both())
    # Behind the bumpers, and the black lip under the front one.
    add("void", box((2.02, 0.42, 0), (0.12, 0.15, 0.66), 0.05, 2))
    add("void", box((-1.98, 0.50, 0), (0.10, 0.19, 0.66), 0.05, 2))
    u = L(-0.83, 0.83, arc_steps(48))
    q = S.bumper(True)(u, np.full_like(u, 0.965))
    q[:, 1] = 0.232
    q[:, 0] -= 0.110 * (1 - 0.7 * S.smooth((np.abs(u) - 0.55) / 0.25))
    q[:, 2] *= 0.955
    add("black", sweep(q, [(-0.003, -0.022), (0.003, -0.022), (0.006, 0.020), (-0.006, 0.020)], shut=True))
    # Floor, sills, subframe rails, tank, axle.
    add("void", box((-0.02, 0.235, 0), (0.80, 0.020, 0.70), 0.01, 1))
    add("void", box((1.40, 0.330, 0), (0.60, 0.05, 0.42), 0.03, 2))
    add("void", box((-1.62, 0.36, 0), (0.42, 0.08, 0.50), 0.05, 2))
    x = L(-0.80, 0.90, 12)
    add("black", sweep(np.stack([x, np.full(12, 0.215), np.full(12, 0.800)], -1), [(-0.002, -0.012), (0.002, -0.012), (0.004, 0.012), (-0.004, 0.012)], shut=True).both())
    add("steel", tube([(-1.263, 0.322, -0.62), (-1.263, 0.322, 0.62)], 0.036, 14))
    add("steel", turn(lathe([(0.0001, 0.11), (0.06, 0.10), (0.115, 0.05), (0.125, 0.0), (0.115, -0.05), (0.06, -0.10), (0.0001, -0.11)], n=24), "z", np.pi / 2).move((-1.263, 0.322, 0)))
    for s in (1, -1):
        add("steel", tube([(0.55, 0.235, s * 0.22), (-0.6, 0.215, s * 0.24), (-0.95, 0.24, s * 0.30)], 0.030, 12))
        add("black", tube([(1.31, 0.322, s * 0.44), (1.31, 0.322, s * 0.62)], 0.05, 14))
        add("steel", tube([(1.31, 0.23, s * 0.36), (1.31, 0.235, s * 0.64)], 0.022, 10))
        # Silencer and tail pipe, sweeping out behind the wheel to a polished tip, cut upright.
        add("steel", tube([(-0.95, 0.24, s * 0.30), (-1.10, 0.44, s * 0.40), (-1.35, 0.46, s * 0.42), (-1.60, 0.38, s * 0.50), (-1.80, 0.305, s * 0.600), (-1.92, 0.290, s * 0.626), (-1.99, 0.290, s * 0.627)], 0.0265, 14))
        wall = lathe([(0.0278, -0.02), (0.0278, 0.16), (0.0280, 0.222), (0.0291, 0.2245), (0.0304, 0.2230), (0.0308, 0.2190), (0.0305, 0.200), (0.0302, 0.100), (0.0300, 0.0), (0.0270, -0.02)], n=36)
        away = unit(wall.p * [1, 0, 1])
        inside = np.hypot(wall.p[:, 0], wall.p[:, 2]) < 0.0285
        if ((wall.n * away).sum(1)[~inside]).mean() < 0:
            wall = Mesh(wall.p, -wall.n, wall.f).fixed()
        dark = inside & (wall.p[:, 1] < 0.215)
        lean = lambda m: Mesh(np.stack([m.p[:, 0], m.p[:, 1] + 0.30 * m.p[:, 0] * S.smooth((m.p[:, 1] - 0.10) / 0.10), m.p[:, 2]], -1), m.n, m.f)
        place = lambda m: turn(lean(m), "z", np.pi / 2).move((-1.980, 0.290, s * 0.627))
        add("chrome", place(Mesh(wall.p, wall.n, wall.f[~dark[wall.f].all(1)])))
        add("void", place(Mesh(wall.p, wall.n, wall.f[dark[wall.f].all(1)])))
        plug = lathe([(0.0278, 0.05), (0.0001, 0.05)], n=20)
        add("void", place(plug).both())
    return out


def build():
    return windscreen() + cowl() + belt() + soft_top() + mirrors() + badges() + spoiler() + aerial() + underside()

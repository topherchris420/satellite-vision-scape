"""Headlamps, grille, tail lamps and the number plate."""
import numpy as np
import body
import surf as S
from kit import *

L = np.linspace
BODY = -1
front = S.metric(S.nose, S.nose_plan)
rear = S.metric(S.tail, S.tail_plan)
uz = lambda z: S.at_z(S.nose_plan, z) * S.nose_plan.length
tz = lambda z: S.at_z(S.tail_plan, z) * S.tail_plan.length
def at(fn, out):
    return lambda u, v: fn(u, v, out)


def curve(pts, n=24):
    return [tuple(q) for q in S.path(pts)(L(0, 1, n))]


def lines(poly, du, dv):
    p = np.asarray(poly)
    a, b = p.min(0), p.max(0)
    return np.arange(b[1], a[1], -dv)[::-1], np.arange(a[0], b[0], du)


def facing(fn, poly):
    """+1 if (along, up) on this face turns outwards, -1 if inwards."""
    u, v = np.mean(np.asarray(poly, float), 0)
    c = np.array([[u, v]])
    _, n, _, _ = surface(lambda a, b: fn(a, b, 0.0), c)
    return 1 if n[0] @ (fn(c[:, 0], c[:, 1], 0.01) - fn(c[:, 0], c[:, 1], 0.0))[0] > 0 else -1


def shell(fn, poly, out=0.0, du=0.02, dv=0.02, depth=0.010, radius=0.0028, gap=0.003, holes=(), hem=True, step=0.010):
    r, c = lines(poly, du, dv)
    return panel(at(fn, out), poly, r, c, out=facing(fn, poly), depth=depth, radius=radius, gap=gap, holes=holes, hem=hem, step=step)


def flutes(fn, poly, pitch, height, back, along="y", bowl=0.0, per=4, rows=8, margin=0.004):
    """A reflector behind a lens, pressed into fine ribs. along: the way each rib runs."""
    p = np.asarray(poly)
    (a0, b0), (a1, b1) = p.min(0) + margin, p.max(0) - margin
    k = max(2, int(round(((a1 - a0) if along == "y" else (b1 - b0)) / pitch)))
    q = max(2, int(round(per * min(DETAIL, 1.5))))
    t = L(0, 1, k * q + 1)
    us, vs = (L(a0, a1, len(t)), L(b0, b1, rows)) if along == "y" else (L(a0, a1, rows * 2), L(b0, b1, len(t)))

    def f(u, v):
        r = ((u - a0) if along == "y" else (v - b0)) / pitch
        rib = height * np.abs(np.sin(np.pi * r))
        c = bowl * np.clip(1 - ((u - (a0 + a1) / 2) / ((a1 - a0) / 2)) ** 2, 0, 1) ** 0.6 * np.clip(1 - ((v - (b0 + b1) / 2) / ((b1 - b0) / 2)) ** 2, 0, 1) ** 0.6
        return fn(u, v, -back - c + rib)

    m = grid(f, us, vs, facing(fn, poly))
    # Cut to the lens outline: whatever straddles it is drawn in to its edge.
    uv = np.array([(u, v) for v in vs for u in us])
    line = dense(p, 0.004)
    inside = within(uv, line)
    m.f = m.f[inside[m.f].any(1)]
    out = np.setdiff1d(np.unique(m.f), np.nonzero(inside)[0])
    if len(out):
        near = line[np.argmin(((uv[out][:, None] - line[None]) ** 2).sum(-1), 1)]
        m.p[out] = f(near[:, 0], near[:, 1])
    used, back_ = np.unique(m.f, return_inverse=True)
    return Mesh(m.p[used], m.n[used], back_.reshape(-1, 3))


def bulb(fn, u, v, back, r=0.011, length=0.034):
    """A capsule standing out of the reflector."""
    a, b = fn(np.array([u]), np.array([v]), -back)[0], fn(np.array([u]), np.array([v]), -back + 0.01)[0]
    d = unit(b - a)
    x = unit(np.cross(d, [0, 1, 0.01]))
    y = np.cross(x, d)
    prof = [(r * 0.75, 0), (r, length * 0.25), (r, length * 0.7), (r * 0.7, length * 0.93), (0.0004, length)]
    to = lambda rr, t, h: a * 0 + x * (rr * np.cos(t))[:, None] + y * (rr * np.sin(t))[:, None] + d * h[:, None]
    m = lathe(prof, to, n=14)
    return m.move(a)


#: Where the turn lamp meets the headlamp, and where its amber half starts, (along, height).
DIVIDE = [(0.6205, 0.560), (0.6230, 0.580), (0.6235, 0.625), (0.6305, 0.668), (0.6410, 0.712), (0.6480, 0.735)]
AMBER = [(0.8080, 0.560), (0.8065, 0.587), (0.8050, 0.608), (0.8125, 0.652), (0.8270, 0.680), (0.8310, 0.705), (0.8320, 0.735)]


def cut(poly, line, side, gap=0.0):
    """The part of an outline on one side of a line that runs up through it."""
    q = dense(np.asarray(poly, float), 0.004)
    f = np.array(line)
    at = lambda v: np.interp(v, f[:, 1], f[:, 0]) + side * gap / 2
    d = (q[:, 0] - at(q[:, 1])) * side
    out = []
    for i in range(len(q)):
        a, b = d[i - 1], d[i]
        if (a > 0) != (b > 0):
            p = q[i - 1] + (q[i] - q[i - 1]) * a / (a - b)
            out.append(("x", p))
        if b > 0:
            out.append(("p", q[i]))
    pts = [p for _, p in out]
    marks = [i for i, (k, _) in enumerate(out) if k == "x"]
    # Follow the line between the two places it is crossed.
    i, j = marks[0], marks[1]
    if j - i == 1:
        lo, hi, head, tail = i, j, pts[: i + 1], pts[j:]
    else:
        lo, hi, head, tail = j, i, pts[i : j + 1], []
    y = L(pts[lo][1], pts[hi][1], 14)[1:-1]
    return np.array(head + [np.array([at(v), v]) for v in y] + tail)


def headlamps():
    out = []
    add = lambda mat, m: out.append((mat, BODY, m.both()))
    whole = np.array(curve(body.HEADLAMP + body.HEADLAMP[:1], 150)[:-1])
    # The glass sits lower than the bonnet's edge and closer to the bumper's.
    drop = lambda p: np.stack([p[:, 0], p[:, 1] - 0.0085 * S.smooth((p[:, 1] - 0.60) / 0.07)], -1)
    glass = drop(inset(dense(whole, 0.004), 0.0050))
    main, side = cut(glass, DIVIDE, -1, 0.0030), cut(glass, DIVIDE, 1, 0.0030)
    for poly in (main, side):
        window = inset(poly, 0.0062)
        add("lens_rim", shell(front, poly, -0.004, holes=[window], depth=0.026, radius=0.0042, gap=0.0, step=0.007))
        add("lens", shell(front, window, -0.0038, depth=0.002, radius=0.0004, gap=0.0, hem=False, du=0.013, dv=0.013, step=0.007))
    # A deep black channel round the set.
    ring = [inset(p, 0.0020) for p in (main, side)]
    add("seal", shell(front, inset(whole, -0.0060), -0.0190, holes=ring, depth=0.05, radius=0.002, gap=0.0, step=0.010))
    # Fine upright ribs on the back of the glass, a bowl behind.
    win = inset(main, 0.0050)
    add("flute", flutes(front, win, 0.0052, 0.0013, 0.0095, rows=7, per=4, margin=0.0))
    add("reflector", flutes(front, main, 0.0300, 0.0010, 0.024, bowl=0.070, rows=16, per=5, margin=0.0))
    clear, amber = cut(side, AMBER, -1, 0.0), cut(side, AMBER, 1, 0.0)
    add("flute", flutes(front, inset(clear, 0.003), 0.0048, 0.0012, 0.0090, rows=6, margin=0.0))
    add("reflector", flutes(front, clear, 0.0135, 0.0050, 0.020, along="x", bowl=0.018, rows=9, margin=0.0))
    add("amber", flutes(front, amber, 0.0100, 0.0016, 0.0085, along="y", rows=9, margin=0.0, bowl=0.006))
    c = np.array([0.470, 0.632])
    add("bulb", bulb(front, *c, 0.088, 0.0080, 0.040))
    add("chrome", bulb(front, *c, 0.050, 0.0100, 0.014))
    add("amber_bulb", bulb(front, 0.725, 0.645, 0.036, 0.0125, 0.024))
    return out


def grille():
    """The black hole in the nose, its radiator, and a running horse on a post."""
    out = []
    black, void = Mesh(), Mesh()
    for y in L(0.592, 0.694, 9):
        z = L(-0.285, 0.285, arc_steps(18))
        line = np.stack([2.205 - 0.55 * z**2 - 0.30 * (y - 0.60), np.full_like(z, y), z], -1)
        black += sweep(line, [(-0.010, -0.0013), (0.010, -0.0013), (0.010, 0.0013), (-0.010, 0.0013)], shut=True)
    for z in L(-0.27, 0.27, 19):
        black += box((2.193 - 0.55 * z * z, 0.645, z), (0.009, 0.056, 0.0012), 0.0008, 1)
    void += box((2.120, 0.640, 0.0), (0.012, 0.075, 0.36), 0.004, 1)
    void += box((2.145, 0.7000, 0.0), (0.040, 0.003, 0.29), 0.002, 1)
    out += [("black", BODY, black), ("void", BODY, void)]
    h = horse(0.163, 0.0045)
    h = turn(turn(h, "y", np.pi / 2), "z", 0.22)
    out.append(("chrome", BODY, h.move((2.2330, 0.6520, -0.002))))
    out.append(("black", BODY, box((2.216, 0.647, 0.0), (0.016, 0.004, 0.010), 0.002, 1)))
    return out


#: A galloping horse, nose to the left, drawn for this model; about 1 long.
HORSE = [(-0.500, 0.030), (-0.488, 0.012), (-0.462, 0.020), (-0.436, 0.040), (-0.405, 0.046), (-0.380, 0.030), (-0.352, -0.004), (-0.330, -0.034), (-0.302, -0.058), (-0.318, -0.078), (-0.350, -0.092), (-0.386, -0.098), (-0.398, -0.128), (-0.386, -0.160), (-0.366, -0.164), (-0.368, -0.136), (-0.352, -0.124), (-0.306, -0.120), (-0.262, -0.112), (-0.240, -0.126), (-0.262, -0.150), (-0.292, -0.176), (-0.304, -0.206), (-0.284, -0.212), (-0.262, -0.190), (-0.222, -0.162), (-0.186, -0.130), (-0.166, -0.098), (-0.100, -0.096), (-0.030, -0.086), (0.030, -0.074), (0.066, -0.092), (0.100, -0.126), (0.140, -0.148), (0.186, -0.158), (0.222, -0.184), (0.246, -0.182), (0.240, -0.160), (0.206, -0.138), (0.164, -0.122), (0.150, -0.100), (0.178, -0.082), (0.218, -0.092), (0.262, -0.112), (0.300, -0.146), (0.326, -0.148), (0.322, -0.124), (0.288, -0.092), (0.246, -0.062), (0.226, -0.032), (0.222, 0.004), (0.236, 0.034), (0.280, 0.040), (0.330, 0.026), (0.380, 0.020), (0.440, 0.034), (0.500, 0.062), (0.450, 0.064), (0.410, 0.060), (0.376, 0.070), (0.320, 0.084), (0.262, 0.084), (0.206, 0.072), (0.150, 0.070), (0.090, 0.058), (0.020, 0.046), (-0.050, 0.044), (-0.110, 0.054), (-0.140, 0.080), (-0.170, 0.116), (-0.206, 0.140), (-0.250, 0.150), (-0.300, 0.146), (-0.330, 0.160), (-0.336, 0.138), (-0.370, 0.118), (-0.410, 0.090), (-0.452, 0.066), (-0.486, 0.050)]


def horse(length, depth):
    """The emblem lying in (x, y), facing +z."""
    o = np.array(HORSE) * length
    q = np.array(smooth_line(np.r_[o, o[:1]], 3))[:-1]
    dome = lambda u, v: np.stack([u, v, 0 * u + depth], -1)
    return panel(dome, q, np.arange(-0.03, 0.03, 0.006), np.arange(-0.09, 0.09, 0.006), depth=depth, gap=0.0, radius=0.0007, step=0.0022)


def badge(c, a, b, tilt=0.0, facing="x"):
    """A plain blue oval in a chrome ring. Faces forward, leaning back by `tilt`."""
    t = L(0, 2 * np.pi, arc_steps(44), False)
    parts = []
    prof = [(0.80, 0.0052, "badge"), (0.86, 0.0048, None), (0.90, 0.0066, None), (0.97, 0.0062, None), (1.0, 0.0035, None), (1.0, -0.004, None)]
    ring = lambda k, h: np.stack([np.full_like(t, h), b * np.sin(t) * k, a * np.cos(t) * k], -1)
    dome = [ring(k, 0.0052 + 0.0016 * (1 - (k / 0.86) ** 2)) for k in (0.02, 0.25, 0.5, 0.7, 0.86)]
    n = [unit(np.stack([np.ones_like(t), 0.12 * k * np.sin(t), 0.06 * k * np.cos(t)], -1)) for k in (0.02, 0.25, 0.5, 0.7, 0.86)]
    face = rings(dome, n) + fan(dome[0], (1, 0, 0))
    rim = []
    for i in range(1, 5):
        p, q = prof[i], prof[i + 1]
        d = unit(np.array([q[0] * b - p[0] * b, q[1] - p[1]]))
        nn = np.stack([np.full_like(t, d[0]), -d[1] * np.sin(t), -d[1] * np.cos(t)], -1)
        rim.append(rings([ring(p[0], p[1]), ring(q[0], q[1])], [nn, nn]))
    out = []
    for mat, m in (("badge", face), ("chrome", merge(rim))):
        m = turn(m, "z", tilt)
        if facing == "-x":
            m = turn(m, "y", np.pi)
        out.append((mat, BODY, m.move(c)))
    return out


#: Outlines of the three bars in each tail lamp, (along the face, height).
BARS = [
    [(0.4679, 0.8935), (0.4715, 0.9015), (0.4837, 0.9116), (0.5089, 0.9185), (0.5466, 0.9213), (0.6065, 0.9205), (0.6663, 0.9165), (0.7073, 0.9108), (0.7482, 0.9018), (0.7766, 0.8922), (0.7905, 0.8840), (0.7930, 0.8780), (0.7880, 0.8735), (0.7703, 0.8729), (0.7104, 0.8748), (0.6285, 0.8763), (0.5372, 0.8775), (0.4837, 0.8797), (0.4715, 0.8840)],
    [(0.4427, 0.8250), (0.4490, 0.8362), (0.4616, 0.8465), (0.4837, 0.8522), (0.5498, 0.8537), (0.6317, 0.8530), (0.7104, 0.8522), (0.7608, 0.8500), (0.8017, 0.8449), (0.8332, 0.8372), (0.8553, 0.8272), (0.8650, 0.8160), (0.8620, 0.8085), (0.8490, 0.8061), (0.7829, 0.8061), (0.7136, 0.8072), (0.6317, 0.8090), (0.5403, 0.8105), (0.4805, 0.8117), (0.4530, 0.8140), (0.4445, 0.8185)],
    [(0.4415, 0.7600), (0.4490, 0.7720), (0.4648, 0.7815), (0.4931, 0.7864), (0.5498, 0.7876), (0.6317, 0.7862), (0.7136, 0.7855), (0.7829, 0.7850), (0.8332, 0.7808), (0.8773, 0.7727), (0.8994, 0.7628), (0.9088, 0.7515), (0.9050, 0.7425), (0.8868, 0.7389), (0.8332, 0.7391), (0.7482, 0.7396), (0.6726, 0.7401), (0.5876, 0.7416), (0.5183, 0.7436), (0.4570, 0.7455), (0.4445, 0.7510)],
]


def on_bumper(front_, z, y, out=0.0):
    """Points on a bumper cover, stood off by `out`."""
    fn = S.bumper(front_)
    uv = np.array([S.bumper_uv(front_, a, b) for a, b in zip(np.atleast_1d(z), np.atleast_1d(y))])
    p, n, _, _ = surface(fn, uv)
    return p + n * (1 if front_ else -1) * out


def tail_lamps():
    out = []
    add = lambda mat, m: out.append((mat, BODY, m.both()))
    bars = [np.array(curve(b + b[:1], 90)[:-1]) for b in BARS]
    # The painted panel they are let into.
    whole = body.TAIL_PANEL + [(0.8868, 0.7205), (0.7829, 0.7212), (0.7136, 0.7222), (0.6317, 0.7236), (0.5403, 0.7262), (0.4144, 0.7285)]
    m = shell(rear, whole, 0.0, holes=bars, depth=0.010, radius=0.0030, gap=0.0036, du=0.018, dv=0.014, step=0.0075)
    add("paint", m)
    n = S.tail_plan.length
    back = [(0.4060, 0.7180), (n * 0.985, 0.7180), (0.8800, 0.8600), (0.8050, 0.9180), (0.6900, 0.9460), (0.4700, 0.9460), (0.4200, 0.9150)]
    add("void", shell(rear, back, -0.0480, hem=False, gap=0.0, du=0.03, dv=0.03, step=0.02))
    # Two clear strips for reversing in the lowest bar, with a red line between them.
    t = [(0.4560, 0.7655), (0.4640, 0.7735), (0.4760, 0.7795), (0.4950, 0.7823), (0.5640, 0.7835), (0.5640, 0.7665)]
    b = [(0.4480, 0.7615), (0.5640, 0.7620), (0.5640, 0.7462), (0.5180, 0.7478), (0.4600, 0.7495), (0.4500, 0.7535)]
    t, b = rounded(t, 0.003, 3), rounded(b, 0.003, 3)
    for k, bar in enumerate(bars):
        holes = [t, b] if k == 2 else []
        add("lens_red", shell(rear, inset(bar, 0.0016), -0.0010, holes=holes, depth=0.012, radius=0.0030, gap=0.0, du=0.014, dv=0.011, step=0.0065))
        add("reflector_red", flutes(rear, bar, 0.0068, 0.0018, 0.013, bowl=0.016, rows=7, margin=-0.001))
    for q in (t, b):
        add("lens_smoke", shell(rear, q, -0.0012, depth=0.003, radius=0.0006, gap=0.0, du=0.012, dv=0.006, hem=False, step=0.006))
        add("reflector", flutes(rear, q, 0.0056, 0.0020, 0.0085, rows=5, margin=-0.002))
    out.extend(stop_lamp())
    out.extend(markers())
    out.extend(plate())
    return out


def stop_lamp():
    """The third brake lamp, let into the boot lid."""
    y = body.CHMSL
    half = [(-0.131, y - 0.0105), (-0.118, y + 0.0115), (0.118, y + 0.0115), (0.131, y - 0.0105)]
    o = rounded(half, [0.006, 0.020, 0.020, 0.006])
    t = L(0.55, 1, 60)
    along = S.spline(list(zip(-S.deck(t, 0.0)[:, 1], t)))
    fn = lambda u, v: S.deck(along(-np.asarray(v, float)), np.asarray(u, float) / 0.70)
    lens = lambda off: (lambda u, v: fn(u, v) + np.array([off, 0, 0]))
    out = [("lens_red", BODY, panel(lens(0.0015), inset(o, 0.0015), np.arange(y - 0.01, y + 0.012, 0.005), np.arange(-0.13, 0.13, 0.02), out=-1, depth=0.012, gap=0.0, radius=0.0025, step=0.006))]
    u = L(-0.129, 0.129, arc_steps(90))
    zig = 0.012 + 0.0022 * np.abs(np.sin(u / 0.0075 * np.pi))
    a, b = fn(u, np.full_like(u, y - 0.0125)), fn(u, np.full_like(u, y + 0.0125))
    zig = zig + 0.004
    ps = [a + np.stack([zig, 0 * u, 0 * u], -1), b + np.stack([zig, 0 * u, 0 * u], -1)]
    g = np.gradient(zig, u)
    nn = unit(np.stack([-np.ones_like(u), 0 * u, g], -1))
    out.append(("reflector_red", BODY, rings(ps, [nn, nn], False)))
    return out


def markers():
    """The red lamps on the sides of the rear bumper."""
    o = [(-1.8700, 0.5935), (-1.8590, 0.6060), (-1.7760, 0.6130), (-1.6925, 0.6188), (-1.6805, 0.6090), (-1.6920, 0.5870), (-1.7760, 0.5795), (-1.8580, 0.5728)]
    fn = S.bumper(False)
    us = L(0.5, 1, 1200)
    plan = S.rear_plan(us)[:, 0]

    def uv(x, y):
        u = float(np.interp(x, plan, us))
        vs = L(0, 1, 400)
        return u, float(np.interp(-y, -fn(np.full(400, u), vs)[:, 1], vs))

    q = np.array([uv(*p) for p in rounded(o, 0.0085, 4)])
    sc = (S.rear_plan.length, S._rear_mid.length)

    def off(d):
        def f(u, v):
            p, n, _, _ = surface(fn, np.stack([np.ravel(u), np.ravel(v)], -1))
            return (p - n * d).reshape(*np.shape(u), 3)
        return f

    lens = panel(off(0.0045), q, np.arange(0.2, 0.6, 0.014), np.arange(0.6, 1.0, 0.012), out=-1, scale=sc, depth=0.0040, gap=0.0, radius=0.0022, step=0.007)
    red = panel(off(0.0012), q, np.arange(0.2, 0.6, 0.014), np.arange(0.6, 1.0, 0.012), out=-1, scale=sc, depth=0.001, gap=0.002, radius=0.0006, step=0.007)
    return [("lens_red", BODY, lens.both()), ("reflector_red", BODY, red.both())]


def plate():
    out = []
    m = box((0, 0, 0), (0.0012, 0.0762, 0.1524), 0.001, 1)
    at = lambda m: m.move((-2.1370, 0.7985, 0.0))
    out.append(("chrome", BODY, at(ring_frame(0.1545, 0.0785, 0.0050, 0.004))))
    out.append(("plate", BODY, at(m)))
    out.append(("chrome", BODY, at(merge([turn(lathe([(0.0001, 0.0035), (0.004, 0.003), (0.0048, 0.0)], n=10), "z", np.pi / 2).move((-0.0015, y, z)) for y in (0.063,) for z in (-0.089, 0.089)]))))
    # A plain blue oval on the right of the lid.
    y, z = 0.9250, 0.3645
    s = body.deck_s(y=y, t=z / 0.70)
    e = 1e-3
    p = S.deck(s, z / 0.70)
    n = unit(np.cross(S.deck(s, z / 0.70 + e) - p, S.deck(s + e, z / 0.70) - p))
    n = n if n[0] < 0 else -n
    lean = np.arcsin(n[1])
    out += [(mat, own, turn(m, "y", np.arctan2(n[2], -n[0])).move(p + n * 0.0012)) for mat, own, m in badge((0, 0, 0), 0.0425, 0.0168, tilt=lean, facing="-x")]
    return out


def ring_frame(a, b, w, d):
    """A thin rectangular frame facing backwards."""
    o = rounded([(-a, -b), (a, -b), (a, b), (-a, b)], 0.008, 4)
    line = np.stack([np.zeros(len(o)), o[:, 1], o[:, 0]], -1)
    n = inset(o, 1e-3) - o if area(o) > 0 else inset(o[::-1], 1e-3)[::-1] - o
    n = unit(np.stack([np.zeros(len(o)), n[:, 1], n[:, 0]], -1))
    b_ = np.tile([-1.0, 0, 0], (len(o), 1))
    return sweep(line, [(-0.001, 0), (-0.001, d * 0.7), (w * 0.3, d), (w * 0.8, d), (w, d * 0.6), (w, 0)], closed=True, shut=True, frames=(n, b_))


def build():
    return headlamps() + grille() + tail_lamps()

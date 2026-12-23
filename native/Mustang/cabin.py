"""The red and black cabin: seats, twin-cowl dashboard, airbag wheel, doors, console and carpet."""
import numpy as np
import surf as S
import body as B
from kit import *

L = np.linspace
BODY, STEER, TACH, SPEED, LEFT, RIGHT = -1, 4, 5, 6, 7, 8
BOLD = "/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf"

HUB, TILT = np.array([0.225, 0.900, -0.36]), 0.42
DIAL = dict(x=0.5050, y=0.918, speed=-0.427, tach=-0.321, r=0.0460, tilt=-0.15)
SEAT_Z = 0.36
ease = S.smooth


def out_of(fn, uv, way):
    """Which sign of du x dv points along `way`."""
    return 1 if surface(fn, np.array([uv], float))[1][0] @ np.asarray(way, float) > 0 else -1


def pad(fn, outline, way, at, nu=8, nv=8, radius=0.02, depth=0.04, step=0.02, holes=(), scale=(1, 1)):
    """An upholstered or moulded panel with a rolled edge."""
    o = np.asarray(outline, float)
    a, b = o.min(0), o.max(0)
    cols, rows = L(a[0], b[0], arc_steps(nu))[1:-1], L(a[1], b[1], arc_steps(nv))[1:-1]
    return panel(fn, o, rows, cols, out_of(fn, at, way), holes=holes, gap=0, radius=radius, depth=depth, step=step, scale=scale)


def channels(u, v, seams, bow, half, depth):
    """Stuffed channels lying across a cushion: rounded between seams that bow by `bow` * v squared."""
    t = np.asarray(u, float) + bow * np.asarray(v, float) ** 2
    s = np.asarray(seams, float)
    i = np.clip(np.searchsorted(s, t) - 1, 0, len(s) - 2)
    k = np.clip((t - s[i]) / (s[i + 1] - s[i]), 0, 1)
    inside = (t > s[0]) & (t < s[-1])
    rib = np.where(inside, np.abs(np.sin(np.pi * k)) ** 0.5, 1.0) - 1
    for e in (s[0], s[-1]):
        rib = np.where(inside, rib, np.minimum(rib, -np.exp(-(((t - e) / 0.006) ** 2))))
    return depth * rib * np.clip((half - np.abs(v)) / 0.008, 0, 1)


def seam_lines(seams, bow, half, mid=0.0, side=1):
    """Lines of (u, v) points that follow the channels, close together where they turn in."""
    v = L(-half, half, arc_steps(26))
    s = np.asarray(seams, float)
    at = []
    for i, c in enumerate(s):
        near = [-0.0012, 0.0012, -0.004, 0.004, -0.009, 0.009, -0.016, 0.016]
        at += [c + d for d in near if not (i == 0 and d < -0.01) and not (i == len(s) - 1 and d > 0.01)]
    at += list((s[1:] + s[:-1]) / 2)
    return [np.stack([a - bow * v**2, mid + side * v], -1) for a in at]


# -- Seats ----------------------------------------------------------------------------
def front_seat(s):
    out = []
    add = lambda mat, m: out.append((mat, BODY, m.move((0, 0, s * SEAT_Z))))
    side_seam = lambda q, w=0.138: -0.0065 * np.exp(-(((np.abs(q) - w) / 0.0045) ** 2))
    # Cushion. u: forward, v: across. It falls away over the front edge.
    seams = [-0.215, -0.140, -0.066, 0.006, 0.076]

    def cushion(u, v):
        q = np.abs(v)
        up_ = 0.034 * ease((q - 0.140) / 0.070) * ease((0.10 - u) / 0.16) - 0.020 * ease((q - 0.224) / 0.040)
        sag = -0.014 * np.exp(-(((u + 0.12) / 0.17) ** 2)) * (1 - (v / 0.27) ** 2)
        fall = -0.105 * np.clip((u - 0.070) / 0.115, 0, 1) ** 2.4
        y = 0.500 + 0.105 * (u + 0.32) + up_ + sag + fall + side_seam(v) * ease((0.10 - u) / 0.03)
        return np.stack([u, y + channels(u, v, seams, 0.85, 0.137, 0.0085) + wrinkle(u, v, 3.0) * 0.7, v], -1)

    o = rounded([(-0.365, -0.236), (0.120, -0.252), (0.182, -0.215), (0.182, 0.215), (0.120, 0.252), (-0.365, 0.236)], [0.035, 0.06, 0.05, 0.05, 0.06, 0.035], 6)
    vs = np.unique(np.round(np.r_[L(-0.130, 0.130, arc_steps(15)), 0.134, 0.138, 0.142, -0.134, -0.138, -0.142, L(0.150, 0.24, 9), -L(0.150, 0.24, 9)], 5))
    us = np.unique(np.round(np.r_[L(-0.35, 0.175, arc_steps(56))], 5))
    add("seat", panel(cushion, o, vs, us, out_of(cushion, (0, 0), (0, 1, 0)), along=seam_lines(seams, 0.85, 0.133), gap=0, radius=0.030, depth=0.105, step=0.016, into=(0, -1, 0)))

    # Backrest. u: up along the back, v: across. Leans back.
    rec = np.radians(22)
    up, fw = np.array([-np.sin(rec), np.cos(rec), 0]), np.array([np.cos(rec), np.sin(rec), 0])
    foot = np.array([-0.262, 0.492, 0])
    wide = lambda u: np.interp(u, [0, 0.28, 0.46, 0.54, 0.60], [1.0, 1.0, 0.93, 0.86, 0.78])
    bseams = [0.105, 0.185, 0.262, 0.335]

    def back(u, v):
        q = v / wide(u)
        curve = -0.020 * np.sin(np.pi * np.clip(u / 0.56, 0, 1)) + 0.017 * np.exp(-(((u - 0.15) / 0.10) ** 2)) * (np.abs(q) < 0.2)
        b = 0.048 * ease((np.abs(q) - 0.130) / 0.075) * ease((0.54 - u) / 0.20) - 0.022 * ease((np.abs(q) - 0.222) / 0.045)
        roll = -0.030 * np.clip((u - 0.47) / 0.10, 0, 1) ** 2
        d = 0.055 + curve + b + roll + side_seam(q, 0.134) * ease((0.545 - u) / 0.03) + channels(u, v, bseams, -0.75, 0.133, 0.0085) + wrinkle(u + 1.3, v, 4.0) * 0.6
        return foot + u[..., None] * up + d[..., None] * fw + v[..., None] * np.array([0, 0, 1.0])

    ob = rounded([(0.0, -0.246), (0.0, 0.246), (0.34, 0.255), (0.565, 0.186), (0.565, -0.186), (0.34, -0.255)], [0.03, 0.03, 0.12, 0.080, 0.080, 0.12], 8)
    us = np.unique(np.round(L(0.012, 0.556, arc_steps(56)), 5))
    vs = np.unique(np.round(np.r_[L(-0.126, 0.126, arc_steps(15)), 0.130, 0.134, 0.138, -0.130, -0.134, -0.138, L(0.146, 0.24, 9), -L(0.146, 0.24, 9)], 5))
    add("seat", panel(back, ob, vs, us, out_of(back, (0.3, 0.0), fw), along=seam_lines(bseams, -0.75, 0.129), gap=0, radius=0.032, depth=0.075, step=0.016, into=-fw))
    shell_ = lambda u, v: foot + u[..., None] * up + (-0.052 - 0.012 * (1 - (v / 0.26) ** 2))[..., None] * fw + v[..., None] * np.array([0, 0, 1.0])
    add("trim", panel(shell_, inset(dense(ob, 0.02), 0.009), L(-0.24, 0.24, 9), L(0.02, 0.55, 9), out_of(shell_, (0.3, 0.0), -fw), gap=0, radius=0.028, depth=0.085, step=0.025, into=fw))
    # Welt along the edges of the bolsters, over the shoulders and round the cushion.
    t = np.array(ob)
    rim = inset(dense(t, 0.02), 0.012)
    rim = rim[rim[:, 0] > 0.02]
    k = np.argmax(np.linalg.norm(np.diff(np.r_[rim, rim[:1]], axis=0), axis=1))
    rim = np.roll(rim, -k - 1, 0)
    add("seat", sweep(back(rim[:, 0], rim[:, 1]) + fw * 0.0015, circle(0.0030, 6), shut=True, up=(0.3, 0.2, 1)))
    rim = inset(dense(np.array(o), 0.02), 0.012)
    rim = rim[rim[:, 0] > -0.33]
    k = np.argmax(np.linalg.norm(np.diff(np.r_[rim, rim[:1]], axis=0), axis=1))
    rim = np.roll(rim, -k - 1, 0)
    add("seat", sweep(cushion(rim[:, 0], rim[:, 1]) + [0, 0.0012, 0], circle(0.0030, 6), shut=True, up=(0.1, 1, 0.05)))
    # Headrest: a plump roll on two posts.
    hc = foot + up * 0.612 + fw * 0.020
    lean = lambda m: turn(m, "z", rec * 0.75).move(hc)
    add("seat", lean(flat_normals(pillow((0.050, 0.055, 0.130), 0.044, (0.010, 0.006, 0.003)), 60)))
    for x in (-0.028, 0.028):
        o_ = rounded([(-0.0525, -0.1275), (-0.0525, 0.1275), (0.0525, 0.1275), (0.0525, -0.1275)], 0.040, 7)
        add("seat", lean(sweep(np.stack([np.full(len(o_), x), o_[:, 0] + np.sign(o_[:, 0]) * 0.0062 * (1 - (o_[:, 1] / 0.130) ** 2), o_[:, 1] + np.sign(o_[:, 1]) * 0.0018], -1), circle(0.0026, 6), closed=True, shut=True, up=(1, 0, 0))))
    for z in (-0.055, 0.055):
        add("chrome", tube([foot + up * 0.52 + fw * 0.010 + [0, 0, z], hc - up * 0.02 + [0, 0, z]], 0.0055, 10))
    # Runners, recliner cover and its lever.
    for z in (-0.19, 0.19):
        add("black", box((-0.08, 0.305, z), (0.24, 0.022, 0.018), 0.006, 1))
    add("black", box((-0.09, 0.380, 0), (0.245, 0.055, 0.222), 0.03, 2))
    for k in (1, -1):
        add("black", box((-0.292, 0.452, k * 0.254), (0.066, 0.046, 0.016), 0.014, 3, tilt=0.35))
    add("black", turn(box((0.060, 0, 0), (0.052, 0.009, 0.007), 0.005, 2), "z", 0.14).move((-0.250, 0.452, s * 0.276)))
    # Buckle on its stalk, by the tunnel.
    add("black", turn(box((0, 0, 0), (0.012, 0.045, 0.022), 0.006, 2), "z", 0.25).move((-0.285, 0.545, -s * 0.262)))
    add("tail_red", turn(box((0, 0.0455, 0), (0.007, 0.002, 0.016), 0.001, 1), "z", 0.25).move((-0.285, 0.545, -s * 0.262)))
    return out


def pillow(half, r, puff, step=0.009):
    """A stuffed pad: a box with rounded edges whose faces swell towards the middle."""
    h, parts = np.array(half, float), []
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3
        us, vs = (np.unique(np.r_[-h[k] + r * (1 - np.cos(L(0, np.pi / 2, 6))), L(-h[k] + r, h[k] - r, arc_steps((h[k] - r) * 2 / step) + 1), h[k] - r * (1 - np.cos(L(0, np.pi / 2, 6)))]) for k in (b, c))
        for sign in (1, -1):
            def face(u, v):
                q = np.zeros(u.shape + (3,))
                q[..., a], q[..., b], q[..., c] = sign * h[a], u, v
                inner = np.clip(q, -h + r, h - r)
                q = inner + unit(q - inner) * r
                fill = (1 - (u / h[b]) ** 2) * (1 - (v / h[c]) ** 2)
                q[..., a] += sign * puff[a] * np.clip(fill, 0, 1) ** 0.6
                return q
            parts.append(grid(face, us, vs, out=sign))
    return merge(parts)


def wrinkle(u, v, k):
    """The small slack folds of worn leather: metres."""
    return 0.0016 * np.sin(23 * u + 31 * v + k) * np.sin(41 * u - 17 * v + 2.1 * k) + 0.0010 * np.sin(67 * u + 19 * v + 1.7 * k) * np.sin(29 * v - 13 * u)


def rear_seat():
    out = []
    add = lambda mat, m: out.append((mat, BODY, m))
    split = lambda v: np.abs(v) - 0.300

    def bench(u, v):
        q = split(v)
        y = 0.500 + 0.10 * (u + 0.95) - 0.030 * (1 - np.clip(q / 0.24, -1, 1) ** 2)
        y = y - 0.007 * np.exp(-(((np.abs(q) - 0.165) / 0.005) ** 2)) + channels(u, q, [-0.905, -0.840, -0.775, -0.710, -0.650], 0.5, 0.164, 0.008)
        return np.stack([u, y + 0.020 * np.exp(-((v / 0.07) ** 2)) + wrinkle(u, v, 7.0) * 0.7, v], -1)

    o = rounded([(-0.98, -0.560), (-0.605, -0.585), (-0.605, 0.585), (-0.98, 0.560)], 0.04, 6)
    q = np.r_[L(-0.155, 0.155, arc_steps(13)), 0.160, 0.165, 0.170, -0.160, -0.165, -0.170]
    vs = np.unique(np.round(np.r_[0.300 + q, -0.300 - q, L(-0.12, 0.12, 9), 0.50, 0.54, -0.50, -0.54], 5))
    add("seat", panel(bench, o, vs, L(-0.97, -0.615, arc_steps(34)), out_of(bench, (-0.8, 0.2), (0, 1, 0)), along=[q for k in (1, -1) for q in seam_lines([-0.905, -0.840, -0.775, -0.710, -0.650], 0.5, 0.160, k * 0.300)], gap=0, radius=0.035, depth=0.16, step=0.025))
    rec = np.radians(24)
    up, fw = np.array([-np.sin(rec), np.cos(rec), 0]), np.array([np.cos(rec), np.sin(rec), 0])
    foot = np.array([-0.905, 0.500, 0])

    def back(u, v):
        q = split(v)
        d = 0.055 - 0.022 * (1 - np.clip(q / 0.24, -1, 1) ** 2) * ease((0.42 - u) / 0.1)
        d = d - 0.007 * np.exp(-(((np.abs(q) - 0.165) / 0.005) ** 2)) + channels(u, q, [0.080, 0.165, 0.250, 0.335], 0.0, 0.164, 0.008) + wrinkle(u, v, 9.0) * 0.7
        return foot + u[..., None] * up + d[..., None] * fw + v[..., None] * np.array([0, 0, 1.0])

    o = rounded([(0.0, -0.560), (0.0, 0.560), (0.435, 0.555), (0.435, -0.555)], [0.03, 0.03, 0.06, 0.06], 6)
    add("seat", panel(back, o, vs, L(0.012, 0.425, arc_steps(38)), out_of(back, (0.2, 0.2), fw), along=[q for k in (1, -1) for q in seam_lines([0.080, 0.165, 0.250, 0.335], 0.0, 0.160, k * 0.300)], gap=0, radius=0.035, depth=0.09, step=0.025, into=-fw))
    return out


# -- Wheel ----------------------------------------------------------------------------
RIM = 0.183


def steering():
    """Four-spoke airbag wheel, built flat and then tilted onto the column."""
    out = []
    # Flat frame: a right, b up in the wheel's plane, c towards the driver.
    e_c = np.array([-np.cos(TILT), np.sin(TILT), 0.0])
    e_b = np.array([np.sin(TILT), np.cos(TILT), 0.0])
    e_a = np.array([0, 0, 1.0])
    place = lambda p: HUB + p[..., 0:1] * e_a + p[..., 1:2] * e_b + p[..., 2:3] * e_c

    def add(mat, m):
        out.append((mat, STEER, Mesh(place(m.p), m.n[..., 0:1] * e_a + m.n[..., 1:2] * e_b + m.n[..., 2:3] * e_c, m.f).fixed()))

    # The rim: red leather, with black grips at the sides.
    def arc(mat, a0, a1, swell=0.0):
        a = L(a0, a1, arc_steps(max(8, int(abs(a1 - a0) / 0.075))))
        rad = np.stack([np.cos(a), np.sin(a), 0 * a], -1)
        k = np.clip(np.minimum(a - a0, a1 - a) / 0.05, 0, 1)
        fat = 1 + 0.07 * np.exp(-(((np.abs(np.sin(a)) - 0.12) / 0.16) ** 2)) + swell * ease(k)
        t = L(0, 2 * np.pi, arc_steps(16) + 1)
        ps = [rad * (RIM + 0.0140 * fat * np.cos(q))[:, None] + np.array([0, 0, 1.0]) * (0.0165 * fat * np.sin(q))[:, None] for q in t]
        ns = [rad * np.cos(q) + np.array([0, 0, 1.0]) * np.sin(q) for q in t]
        add(mat, rings(ps, ns, False))

    g = 0.62
    arc("seat", g, np.pi - g)
    arc("black", np.pi - g, np.pi + g + 0.10, 0.012)
    arc("seat", np.pi + g + 0.10, 2 * np.pi - g - 0.10)
    arc("black", -g - 0.10, g, 0.012)
    # A seam where the colours meet, and stitches along the inside of the rim.
    for a in (g, np.pi - g, np.pi + g + 0.10, -g - 0.10):
        c, d = np.array([np.cos(a), np.sin(a), 0]) * RIM, np.array([-np.sin(a), np.cos(a), 0])
        t = L(0, 2 * np.pi, 20, False)
        r_ = np.array([np.cos(a), np.sin(a), 0])
        add("void", sweep(c + r_ * 0.0146 * np.cos(t)[:, None] + np.array([0, 0, 1.0]) * 0.0171 * np.sin(t)[:, None], circle(0.0007, 4), closed=True, shut=True, up=d))

    # Pad: a soft cushion, its corners drawn out towards the spokes.
    bow = lambda x, y: 0.034 - 0.60 * x**2 - 1.0 * (y - 0.004) ** 2
    f = lambda x, y: np.stack([x, y, bow(x, y)], -1)
    side = [(0.0880, 0.0350), (0.0835, 0.0170), (0.0800, -0.0040), (0.0800, -0.0250), (0.0830, -0.0440)]
    o = [(-0.055, 0.0665), (0.055, 0.0665), (0.0850, 0.0600)] + side + [(0.0720, -0.0610), (0.040, -0.0690), (-0.040, -0.0690), (-0.0720, -0.0610)] + [(-a, b) for a, b in side[::-1]] + [(-0.0850, 0.0600)]
    o = rounded(o, [0.03, 0.03, 0.016, 0.02, 0.02, 0.03, 0.03, 0.02, 0.018, 0.03, 0.03, 0.018, 0.02, 0.03, 0.03, 0.02, 0.02, 0.016], 4)
    add("trim", pad(f, o, (0, 0, 1), (0, 0), 16, 12, 0.010, 0.034, 0.008))
    import lamps
    h = lamps.horse(0.066, 0.0022)
    add("trim", h.map(lambda p: np.stack([p[:, 0], p[:, 1] + 0.020, bow(p[:, 0], p[:, 1] + 0.020) + p[:, 2] - 0.0002], -1)))
    x = L(-0.046, 0.046, 14)
    add("trim", sweep(f(x, np.full_like(x, -0.012)) + [0, 0, 0.0002], circle(0.0010, 6), shut=True, up=(0, 0, 1)))
    # Raised dots at both ends of the pad.
    dots = []
    for sx in (1, -1):
        for i in range(4):
            for j in range(5):
                x_, y_ = sx * (0.056 + 0.0055 * i), 0.006 - 0.0062 * j + 0.0031 * (i % 2)
                dots.append(lathe([(0.0001, 0.0009), (0.0010, 0.0007), (0.0017, -0.0003)], lambda r, t, z: np.stack([r * np.cos(t), r * np.sin(t), z], -1), n=8).move((x_, y_, bow(x_, y_))))
    dots = merge(dots)
    add("trim", Mesh(dots.p, dots.n * np.sign(dots.n[:, 2:].sum()), dots.f).fixed())
    for sx in (1, -1):
        # Speed-control buttons in the hollows beside the pad.
        pod = rounded([(sx * a, b) for a, b in ((0.0915, 0.0330), (0.1040, 0.0230), (0.1080, -0.0040), (0.1030, -0.0330), (0.0880, -0.0440), (0.0845, -0.0250), (0.0850, -0.0040))], 0.006, 4)
        pod = pod if sx > 0 else pod[::-1]
        q = lambda x, y: np.stack([x, y, bow(x, y) + 0.0010], -1)
        add("steel_grey", panel(q, pod, L(-0.04, 0.03, 6), np.sort(sx * L(0.086, 0.106, 4)), 1, gap=0, radius=0.003, depth=0.020, step=0.008))
        for y in (0.010, -0.014):
            x = sx * L(0.0845, 0.1070, 5)
            add("void", sweep(q(x, np.full_like(x, y)) + [0, 0, 0.0002], circle(0.0006, 4), shut=True, up=(0, 0, 1)))
        # Arms: thick, padded, flaring into the rim.
        for y0, y1, w0, w1 in ((0.0480, 0.0640, 0.0165, 0.0180), (-0.0560, -0.0990, 0.0150, 0.0190)):
            xe = np.sqrt(RIM**2 - y1**2)
            n = arc_steps(12)
            t = L(0, 1, n)
            line = np.stack([sx * (0.074 + (xe - 0.074) * t), y0 + (y1 - y0) * t, 0.022 * (1 - t) ** 1.3 - 0.004 * np.sin(np.pi * t)], -1)
            ww = w0 + (w1 - w0) * t + 0.016 * t**5
            prof = [(-1, -0.3), (-0.92, 0.25), (-0.68, 0.62), (-0.3, 0.80), (0.3, 0.80), (0.68, 0.62), (0.92, 0.25), (1, -0.3), (0.7, -0.8), (-0.7, -0.8)]
            d = unit(line[-1] - line[0])
            e = np.array([-d[1], d[0], 0]) * (1 if sx > 0 else -1)
            rr = [line + e * (ww * p)[:, None] + np.array([0, 0, 0.0145 * r]) for p, r in prof]
            nn = [np.tile(unit(e * p + np.array([0, 0, 1.3 * r])), (n, 1)) for p, r in prof]
            add("black", rings(np.array(rr + rr[:1]), np.array(nn + nn[:1]), closed=False))
    # Boss.
    col = lathe([(0.0001, 0.002), (0.060, 0.0), (0.066, -0.02), (0.056, -0.055), (0.0001, -0.055)], lambda r, t, h: np.stack([r * np.cos(t), r * np.sin(t), h], -1), n=28)
    from wheels import face
    add("trim", face(col, lambda p: p * [1, 1, 0] + [0, 0, 0.001]))
    return out


def column():
    """What does not turn: shroud, stalks, ignition."""
    e_c = np.array([-np.cos(TILT), np.sin(TILT), 0.0])
    e_b = np.array([np.sin(TILT), np.cos(TILT), 0.0])
    a, b = HUB - e_c * 0.055, HUB - e_c * 0.30
    n = 8
    line = np.array([a + (b - a) * t for t in L(0, 1, n)])
    prof = rounded([(-0.060, -0.062), (0.060, -0.062), (0.060, 0.034), (-0.060, 0.034)], 0.024, 5)
    out = [("trim", BODY, sweep(line, prof, shut=True, frames=(np.tile([0, 0, 1.0], (n, 1)), np.tile(e_b, (n, 1)))))]
    c = HUB - e_c * 0.085
    out.append(("black", BODY, tube([c + [0, 0, -0.05], c + e_b * 0.004 + [0, 0, -0.10], c + e_b * 0.010 + e_c * 0.012 + [0, 0, -0.150]], 0.0068, 10)))
    out.append(("black", BODY, tube([c + e_b * 0.010 + e_c * 0.012 + [0, 0, -0.145], c + e_b * 0.011 + e_c * 0.013 + [0, 0, -0.178]], 0.0110, 14)))
    k = HUB - e_c * 0.120 + [0, 0, 0.062]
    out.append(("black", BODY, turn(lathe([(0.0001, 0.008), (0.013, 0.007), (0.017, 0.002), (0.019, -0.006)], n=20), "x", np.pi / 2).move(k)))
    out.append(("chrome", BODY, box(k + [0, 0, 0.018], (0.0085, 0.0012, 0.012), 0.0008, 1)))
    return out


# -- Dashboard ---------------------------------------------------------------------------
def top_y(z):
    """The brow of the dash: a high cowl over the dials, a lower one before the passenger."""
    z = np.asarray(z, float)
    return 0.957 + 0.038 * np.exp(-(((z + 0.372) / 0.205) ** 4)) + 0.010 * np.exp(-(((z - 0.40) / 0.22) ** 4)) - 0.022 * np.clip((np.abs(z) - 0.56) / 0.16, 0, 1) ** 2


def face_x(z, y):
    """The side of the dash that faces the seats."""
    z, y = np.broadcast_arrays(np.asarray(z, float), np.asarray(y, float))
    x = 0.424 + 0.30 * np.maximum(y - 0.80, 0) + 2.6 * np.maximum(0.80 - y, 0) ** 2
    ends = 0.075 * np.clip((np.abs(z) - 0.50) / 0.22, 0, 1) ** 2
    hood = -0.030 * np.exp(-(((z + 0.372) / 0.22) ** 4)) * ease((y - 0.86) / 0.12)
    return x + ends + hood


def on_face(k=0.0):
    return lambda z, y: np.stack([face_x(z, y) - k, y, z], -1)


#: The lower edge of the black pad on the passenger's side: an arch over a red panel.
ARCH = [(0.128, 0.845), (0.146, 0.880), (0.185, 0.913), (0.250, 0.934), (0.340, 0.942), (0.440, 0.940), (0.530, 0.928), (0.600, 0.905), (0.650, 0.872), (0.690, 0.835)]
WINDOW = [(-0.578, 0.858), (-0.166, 0.858), (-0.168, 0.900), (-0.205, 0.942), (-0.275, 0.966), (-0.372, 0.973), (-0.469, 0.966), (-0.540, 0.942), (-0.577, 0.900)]


def frame(c, normal, up=(0, 1, 0)):
    """Local axes on a face: a to the right seen from the driver, b up, c out of it."""
    n = unit(np.asarray(normal, float))
    a = unit(np.cross(up, n))
    a = a * np.sign(a[2])
    b = np.cross(a, n) * -1
    b = b * np.sign(b[1])
    c = np.asarray(c, float)

    def put(m):
        return Mesh(c + m.p[:, 0:1] * a + m.p[:, 1:2] * b + m.p[:, 2:3] * n, m.n[:, 0:1] * a + m.n[:, 1:2] * b + m.n[:, 2:3] * n, m.f.copy()).fixed()

    return put


def flat(o, z=0.0, radius=0.002, depth=0.006, holes=(), step=0.012, crown=0.0):
    f = lambda x, y: np.stack([x, y, z + crown * (1 - (x / max(abs(np.asarray(o)[:, 0]).max(), 1e-6)) ** 2)], -1)
    o = np.asarray(o, float)
    a, b = o.min(0), o.max(0)
    return panel(f, o, L(a[1], b[1], 5)[1:-1], L(a[0], b[0], 8)[1:-1], 1, holes=holes, gap=0, radius=radius, depth=depth, step=step)


rect = lambda w, h, r=0.004, x=0.0, y=0.0, n=4: rounded([(x - w, y - h), (x + w, y - h), (x + w, y + h), (x - w, y + h)], r, n)


def vent(w, h):
    """An air outlet in its own flat frame."""
    ms = [("black", flat(rect(w, h, 0.007), 0.004, 0.003, 0.012, holes=[rect(w - 0.008, h - 0.008, 0.004)]))]
    ms.append(("void", flat(rect(w - 0.007, h - 0.007), -0.022, 0.001, 0.0)))
    k = max(3, int(round(h / 0.0085)))
    for y in L(-h + 0.013, h - 0.013, k):
        ms.append(("black", turn(box((0, 0, 0), (w - 0.008, 0.0012, 0.0085), 0.001, 1), "x", 0.35).move((0, y, -0.008))))
    for x in L(-w + 0.012, w - 0.012, 7):
        ms.append(("black", box((x, 0, -0.018), (0.0008, h - 0.008, 0.004), 0.0006, 1)))
    ms.append(("black", box((0, 0, 0.001), (0.0045, 0.006, 0.006), 0.002, 1)))
    return ms


def knob(r, h, mark=True):
    from wheels import face
    to = lambda rr, t, z: np.stack([rr * np.cos(t), rr * np.sin(t), z], -1)
    ms = [("black", face(lathe([(0.0001, h), (r * 0.80, h), (r * 0.92, h * 0.86), (r, 0.003), (r * 1.15, 0.0015), (r * 1.15, 0.0)], to, n=20), lambda p: p + [0, 0, 0.001]))]
    if mark:
        ms.append(("white", box((0, r * 0.5, h), (0.0008, r * 0.34, 0.0005), 0.0003, 1)))
    return ms


def dashboard():
    out = []
    add = lambda mat, m, o=BODY: out.append((mat, o, m))
    # The padded top, from the foot of the glass to the brow.
    zs = np.unique(np.r_[L(-0.735, 0.735, arc_steps(76))])
    q = np.abs(zs) / 0.768
    yt = top_y(zs)
    xb = face_x(zs, yt - 0.012)
    foot = np.stack([0.838 - 0.140 * q**2.3, 0.941 - 0.022 * q**2], -1)
    rows = [foot, np.stack([0.70 - 0.07 * q**2, 0.953 + 0.25 * (yt - 0.957) - 0.012 * q**4], -1), np.stack([0.58 - 0.02 * q**2, 0.961 + 0.75 * (yt - 0.957)], -1), np.stack([xb + 0.050, yt + 0.0045], -1), np.stack([xb + 0.020, yt + 0.0030], -1), np.stack([xb + 0.0045, yt - 0.0040], -1), np.stack([xb - 0.0010, yt - 0.0150], -1), np.stack([xb + 0.0020, yt - 0.0240], -1)]
    rows = np.array(rows)
    P = np.array([smooth_line(rows[:, i], 6) for i in range(len(zs))]).transpose(1, 0, 2)
    P = np.concatenate([P, np.broadcast_to(zs[None, :, None], P.shape[:2] + (1,))], -1)
    n = unit(np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0)))
    n *= np.where((n * [-0.4, 1, 0]).sum(-1, keepdims=True) < 0, -1, 1)
    add("pad", rings(list(P), list(n), False))

    # The black face under the brow: round the dials, across the middle, and the arch.
    f = on_face()
    up_ = out_of(f, (0.4, 0.8), (-1, 0, 0))
    top = [(z, float(top_y(z)) - 0.014) for z in L(0.715, -0.715, 40)]
    black = [(-0.715, 0.848), (-0.128, 0.848), (-0.120, 0.935), (0.120, 0.935)] + B.curve(ARCH, 40) + [(0.715, 0.805)] + top
    window = np.array(B.curve(WINDOW[1:] + WINDOW[:1], 60))
    window = rounded(WINDOW, [0.014, 0.014] + [0.03] * 7, 6)
    add("pad", panel(f, black, L(0.81, 0.99, 16), L(-0.70, 0.70, arc_steps(60)), up_, holes=[window], gap=0, radius=0.007, depth=0.05, step=0.012))
    # Red below: the knee panel, and the great curved panel with the airbag behind it.
    def belly(z, y):
        k = np.sin(np.pi * np.clip((y - 0.60) / 0.33, 0, 1)) ** 0.8
        return np.stack([face_x(z, y) + 0.010 - (0.034 * ease((z - 0.10) / 0.12) + 0.010) * k, y, z], -1)
    left = [(-0.715, 0.843), (-0.120, 0.843), (-0.120, 0.600), (-0.700, 0.612)]
    vl = rect(0.052, 0.034, 0.006, -0.638, 0.795)
    add("trim", panel(belly, rounded(left, [0.004, 0.004, 0.01, 0.03], 4), L(0.62, 0.83, 14), L(-0.69, -0.14, 26), up_, holes=[vl], gap=0, radius=0.006, depth=0.03, step=0.018))
    right = [(0.120, 0.600), (0.700, 0.612), (0.715, 0.798)] + [(a, b - 0.005) for a, b in B.curve(ARCH, 40)[::-1]]
    vr = rect(0.052, 0.034, 0.006, 0.640, 0.790)
    add("trim", panel(belly, right, L(0.62, 0.935, 22), L(0.13, 0.69, 30), up_, holes=[vr], gap=0, radius=0.006, depth=0.03, step=0.014))
    seam = lambda pts, r=0.0011: add("void", sweep(belly(*np.array(B.curve(pts, 40)).T) - [0.0002, 0, 0], circle(r, 4), shut=True, up=(1, 0, 0)))
    seam([(0.150, 0.812), (0.30, 0.800), (0.45, 0.800), (0.580, 0.806)])
    seam([(0.150, 0.812), (0.165, 0.868), (0.215, 0.902), (0.32, 0.918), (0.44, 0.917), (0.53, 0.905), (0.575, 0.875), (0.580, 0.806)], 0.0007)
    seam([(0.160, 0.735), (0.30, 0.732), (0.45, 0.732), (0.580, 0.738), (0.590, 0.700), (0.580, 0.640)])
    seam([(-0.560, 0.700), (-0.40, 0.690), (-0.25, 0.690), (-0.150, 0.700)])
    add("trim", box(belly(np.array(0.37), np.array(0.712)) - [0.002, 0, 0], (0.006, 0.010, 0.034), 0.004, 2))
    add("void", box(belly(np.array(0.37), np.array(0.711)) - [0.0072, 0, 0], (0.0015, 0.0055, 0.026), 0.001, 1))

    # Dials: a dark tunnel down to a black face, under a clear window.
    ring = dense(np.array(window), 0.012)
    a = f(ring[:, 0], ring[:, 1]) + [0.004, 0, 0]
    mid = np.array([0, 0.915, -0.372])
    shrink = lambda k: np.stack([ring[:, 0] * k + (1 - k) * -0.372, ring[:, 1] * k + (1 - k) * 0.915], -1)
    b = shrink(0.985)
    b = np.stack([np.full(len(ring), 0.522) + 0.10 * (b[:, 1] - 0.918), b[:, 1], b[:, 0]], -1)
    n = unit((mid - a) * [0, 1, 1])
    add("black", rings([a, b], [n, n]))
    c, s = np.cos(DIAL["tilt"]), np.sin(DIAL["tilt"])
    on = frame((DIAL["x"] + 0.0045, DIAL["y"], 0), (-c, -s, 0))
    add("dial", on(flat(rect(0.212, 0.064, 0.01, -0.372, -0.002), 0.0, 0.001, 0.0)))

    def ticks(z, y, r, n_, minor, sweep_, big=(0.0010, 0.13), small=(0.0005, 0.07)):
        for i, t in enumerate(L(-sweep_, sweep_, n_)):
            w, l = big if i % minor == 0 else small
            add("white", on(turn(box((0, r * (0.92 - l), 0.0008), (w, r * l, 0.0003), 0.0002, 1), "z", -t).move((z, y, 0))))

    def bezel(z, y, r, cut=None):
        t = L(0, 2 * np.pi, 40, False) if cut is None else L(np.pi / 2 - cut, np.pi / 2 + cut, 30)
        loop = np.stack([z + r * np.cos(t), y + r * np.sin(t), np.full_like(t, 0.001)], -1)
        add("chrome", on(sweep(loop, circle(0.0011, 6), closed=cut is None, shut=True, up=(0, 0, 1))))

    R = DIAL["r"]
    for z, labels, n_, minor in ((DIAL["speed"], [str(i) for i in range(0, 151, 10)], 31, 2), (DIAL["tach"], [str(i) for i in range(8)], 36, 5)):
        ticks(z, 0, R, n_, minor, 2.3)
        bezel(z, 0, R * 1.03)
        for i, lab in enumerate(labels):
            t = -2.3 + 4.6 * i / (len(labels) - 1)
            add("white", on(text(lab, R * (0.15 if len(labels) > 9 else 0.22), 0.0002, 0, BOLD, res=1).move((z + R * 0.66 * np.sin(t), R * 0.66 * np.cos(t), 0.0008))))
    add("white", on(text("RPM x1000", 0.0055, 0.0002, 0, BOLD, res=1).move((DIAL["tach"], 0.012, 0.0008))))
    add("white", on(text("MPH", 0.0060, 0.0002, 0, BOLD, res=1).move((DIAL["speed"], -0.014, 0.0008))))
    add("void", on(flat(rect(0.0165, 0.0036, 0.0008, DIAL["speed"], -0.026), 0.0006, 0.0003, 0.0004)))
    add("white", on(text("0 7 1 9 9 4", 0.0050, 0.0001, 0, BOLD, res=1).move((DIAL["speed"], -0.026, 0.0011))))
    for z, y, lab, at_ in ((-0.512, 0.027, "TEMP", 0.1), (-0.529, -0.027, "FUEL", 0.5), (-0.236, 0.027, "VOLTS", 0.0), (-0.219, -0.027, "OIL", -0.15)):
        ticks(z, y - 0.005, 0.0235, 9, 4, 1.0, (0.0007, 0.10), (0.0004, 0.06))
        bezel(z, y - 0.003, 0.0245)
        add("white", on(text(lab, 0.0040, 0.0002, 0, BOLD, res=1).move((z, y - 0.0165, 0.0008))))
        add("needle", on(turn(box((0, 0.0095, 0.0014), (0.0006, 0.0110, 0.0003), 0.0002, 1), "z", -at_).move((z, y - 0.005, 0))))
        add("black", on(turn(lathe([(0.0001, 0.0030), (0.0045, 0.0026), (0.0052, 0.0)], n=14), "x", np.pi / 2).move((z, y - 0.005, 0))))
    # Needles, pointing straight up; the game turns them about their own hubs.
    from wheels import face
    for z, o in ((DIAL["tach"], TACH), (DIAL["speed"], SPEED)):
        on2 = frame((DIAL["x"], DIAL["y"], z), (-c, -s, 0))
        add("needle", on2(box((0, R * 0.36, 0.0012), (0.0011, R * 0.50, 0.0007), 0.0005, 1)), o)
        h = lathe([(0.0001, 0.0060), (0.0066, 0.0056), (0.0084, 0.004), (0.0084, 0.0)], lambda r, t, z_: np.stack([r * np.cos(t), r * np.sin(t), z_], -1), n=18)
        add("black", on2(face(h, lambda p: p + [0, 0, 0.001])), o)
    g = lambda z, y: np.stack([face_x(z, y) + 0.020, y, z], -1)
    add("glass", panel(g, inset(dense(np.array(window), 0.02), 0.003), L(0.87, 0.96, 4), L(-0.55, -0.19, 8), up_, gap=0, hem=False, step=0.02))
    # Headlamp switch and dimmer on the black face beside the dials.
    p = frame(f(np.array(-0.632), np.array(0.888)), (-1, -0.2, -0.25))
    for mat, m in knob(0.0150, 0.018):
        add(mat, p(m))
    # Side vents, red, let into the panels.
    for z, y, nrm in ((-0.638, 0.795, (-1, -0.05, -0.30)), (0.640, 0.790, (-1, 0.0, -0.36))):
        p = frame(belly(np.array(z), np.array(y)) + [0.004, 0, 0], nrm)
        for mat, m in vent(0.050, 0.032):
            add("trim" if mat == "black" else mat, p(m))
    # Demister slot, and the clock in its little hood on top.
    z = L(-0.50, 0.50, 20)
    q = np.stack([np.interp(np.abs(z), [0, 0.5], [0.775, 0.730]), np.full_like(z, 0.9475), z], -1)
    add("black", sweep(q, [(-0.011, -0.002), (0.011, -0.002), (0.010, 0.0025), (-0.010, 0.0025)], shut=True))
    e = lambda a_, k: np.stack([0.560 - 0.052 * k * np.cos(a_) * 0.0 + 0.055 * (1 - k) * 0 + 0.045 * np.cos(np.pi * k), 0.955 + 0.036 * np.sin(np.pi * np.clip(k, 0, 1)) ** 0.7 * np.clip(1 - np.abs(a_ / 0.085) ** 2.6, 0, 1) ** 0.6, a_], -1)
    add("pad", grid(e, L(-0.085, 0.085, 21), L(0, 0.86, 14), out_of(e, (0.0, 0.4), (0, 1, 0))))
    p = frame((0.5195, 0.9715, 0), (-0.9, 0.35, 0))
    add("black", p(flat(rounded([(-0.070, -0.013), (0.070, -0.013), (0.050, 0.010), (-0.050, 0.010)], 0.008, 4), 0.001, 0.002, 0.006)))
    add("void", p(flat(rect(0.022, 0.0065, 0.002, -0.010, -0.001), 0.0016, 0.0005, 0.0005)))
    add("amber", p(text("12:45", 0.0085, 0.0001, 0, BOLD, spacing=1.15, res=1).move((-0.010, -0.001, 0.0021))))
    return out


#: The middle of the dash and console seen from the side: (x, height), top to tail, and half its width there.
SPINE = [(0.4380, 0.940), (0.4130, 0.860), (0.3870, 0.780), (0.3580, 0.700), (0.3230, 0.630), (0.2720, 0.578), (0.2050, 0.548), (0.1300, 0.533), (0.0600, 0.525)]
HALF = [0.1130, 0.1120, 0.1100, 0.1070, 0.1030, 0.0980, 0.0910, 0.0780, 0.0500]


def spine(k):
    """Along the middle line, k from 0 (the brow) to 1 (behind the gear lever): position and half width."""
    p = S.path(SPINE)(k)
    return p, np.interp(k, L(0, 1, len(HALF)), HALF)


def console():
    out = []
    add = lambda mat, m, o=BODY: out.append((mat, o, m))
    # The dished black panel between the padded rails.
    ks = L(0, 1, arc_steps(44))
    pp, hw = spine(ks)
    d = unit(np.gradient(pp, axis=0))
    nn = np.stack([-d[:, 1], d[:, 0]], -1)
    nn *= np.sign((nn * [-1, 1.2]).sum(-1, keepdims=True))
    dip = np.interp(ks, [0, 0.55, 0.68, 0.95, 1], [0.004, 0.004, 0.016, 0.016, 0.002])
    ws = L(-1, 1, 15)
    rows = []
    for w in ws:
        q = pp - nn * (dip * (1 - np.abs(w) ** 5))[:, None]
        rows.append(np.stack([q[:, 0], q[:, 1], hw * w], -1))
    P = np.array(rows)
    n = unit(np.cross(np.gradient(P, axis=0), np.gradient(P, axis=1)))
    n *= np.where((n * np.r_[-1, 1.2, 0]).sum(-1, keepdims=True) < 0, -1, 1)
    add("black", rings(list(P), list(n), False))
    # Rails: a soft black roll down both sides and round behind the lever.
    a = np.stack([pp[:, 0], pp[:, 1], hw + 0.006], -1)
    t = L(0, np.pi, 14)[1:-1]
    tail, _ = spine(np.array(1.0))
    end = np.stack([tail[0] - 0.030 * np.sin(t), np.full_like(t, tail[1] - 0.001), (hw[-1] + 0.006) * np.cos(t)], -1)
    line = np.r_[a, end, a[::-1] * [1, 1, -1]]
    sd = unit(np.gradient(line, axis=0))
    nl = np.r_[np.c_[nn, 0 * ks], np.tile([0, 1.0, 0], (len(t), 1)), np.c_[nn, 0 * ks][::-1]]
    ac = unit(np.cross(sd, nl))
    prof = rounded([(-0.0115, -0.012), (0.0115, -0.012), (0.0115, 0.0085), (-0.0115, 0.0085)], [0.002, 0.002, 0.0085, 0.0085], 5)
    add("pad", sweep(line, prof, shut=True, frames=(ac, nl)))

    # What is mounted on it.
    def on(y, lift=0.0):
        yy = pp[:, 1]
        k = float(np.interp(-y, -yy, ks))
        q, _ = spine(np.array(k))
        i = int(np.argmin(np.abs(ks - k)))
        nrm = nn[i]
        base = q - nrm * float(np.interp(k, ks, dip)) + nrm * lift
        return frame((base[0], base[1], 0), (nrm[0], nrm[1], 0), up=(d[i][0] * -1, d[i][1] * -1, 0))

    p = on(0.886, 0.004)
    for z in (-0.0475, 0.0475):
        for mat, m in vent(0.0440, 0.0300):
            add(mat, p(m.move((z, 0, 0))))
    p = on(0.810, 0.0015)
    add("black", p(flat(rect(0.0940, 0.0270, 0.004), 0.0025, 0.002, 0.006)))
    for x in (-0.058, 0.0, 0.058):
        for mat, m in knob(0.0140, 0.018):
            add(mat, p(turn(m, "z", 0.6 * np.sign(x)).move((x, -0.001, 0.0025))))
        if x:
            add("white", p(merge([box((x + 0.0195 * np.sin(q), -0.001 + 0.0195 * np.cos(q), 0.0028), (0.0006, 0.0006, 0.0002), 0.0001, 1) for q in L(-1.9, 1.9, 7)])))
        else:
            for mat, a0, a1 in (("badge", -2.0, -0.15), ("tail_red", 0.15, 2.0)):
                q = L(a0, a1, 14)
                add(mat, p(sweep(np.stack([0.0195 * np.sin(q), -0.001 + 0.0195 * np.cos(q), np.full(14, 0.0027)], -1), circle(0.0007, 4), shut=True, up=(0, 0, 1))))
    # Radio with a cassette slot, two knobs and its row of buttons.
    p = on(0.738, 0.0015)
    add("black", p(flat(rect(0.0940, 0.0320, 0.004), 0.0025, 0.002, 0.006)))
    add("void", p(flat(rect(0.040, 0.0075, 0.002, 0, 0.0165), 0.0032, 0.001, 0.001)))
    add("amber", p(text("FM 98.5", 0.0085, 0.0001, 0, BOLD, spacing=1.15, res=1).move((0, 0.0165, 0.0036))))
    for x in (-0.0735, 0.0735):
        for mat, m in knob(0.0100, 0.014):
            add(mat, p(m.move((x, 0.008, 0.0025))))
    for i in range(6):
        add("void", p(box((-0.0450 + 0.018 * i, -0.0045, 0.0035), (0.0076, 0.0044, 0.0022), 0.0012, 1)))
    add("void", p(box((0, -0.0205, 0.0030), (0.050, 0.0050, 0.0012), 0.001, 1)))
    # Cubby.
    p = on(0.667, 0.0015)
    add("void", p(flat(rect(0.080, 0.0230, 0.005), 0.0006, 0.001, 0.0)))
    add("black", p(flat(rect(0.0880, 0.0300, 0.006), 0.0022, 0.0015, 0.004, holes=[rect(0.079, 0.0215, 0.005)])))

    # Red flanks, falling from the rails to the floor, and the bridge back to the bin.
    base = np.interp(ks, [0, 0.35, 0.60, 1], [0.60, 0.42, 0.30, 0.28])
    keep = pp[:, 1] < 0.80
    rows = []
    for u, out_, drop in ((0.0, 0.008, 0.0), (0.05, 0.016, 0.004), (0.12, 0.021, 0.03), (0.35, 0.024, 0.0), (0.70, 0.027, 0.0), (1.0, 0.030, 0.0)):
        y = pp[:, 1] - 0.004 + (base - pp[:, 1]) * u
        rows.append(np.stack([pp[:, 0] - 0.0 * u, y, np.maximum(hw, 0.080) * (1 if u else 1) + out_ + np.where(hw < 0.080, (hw - 0.080) * (1 - u) ** 4, 0)], -1)[keep])
    add("trim", _skin(rows, np.array([0.2, 0.45, 0.0])).both())
    # x, half width, height of the top; the bin rises between the seats.
    st = np.array([(0.075, 0.108, 0.520), (0.02, 0.107, 0.517), (-0.05, 0.105, 0.517), (-0.105, 0.103, 0.524), (-0.150, 0.099, 0.545), (-0.195, 0.094, 0.572), (-0.250, 0.090, 0.584), (-0.42, 0.088, 0.584), (-0.47, 0.086, 0.575)])
    xs = L(0.075, -0.47, arc_steps(30))
    wid, hi = (np.interp(xs, st[::-1, 0], st[::-1, k]) for k in (1, 2))
    prof = [(1.04, 0.0), (1.02, 0.5), (1.0, 0.86), (0.97, 0.95), (0.90, 0.99), (0.80, 1.0), (0.4, 1.0), (0, 1.0)]
    prof = prof + [(-a, b) for a, b in prof[-2::-1]]
    ps = [np.stack([xs, 0.28 + (hi - 0.28) * b, wid * a], -1) for a, b in prof]
    add("trim", _skin(ps, np.array([-0.2, 0.40, 0])))
    e = np.array([q[-1] for q in ps])
    add("trim", fan(e, (-1, 0, 0)))
    # The padded lid of the bin, black.
    m = pillow((0.150, 0.0150, 0.083), 0.0145, (0.004, 0.005, 0.002))
    add("pad", turn(m, "z", 0.02).move((-0.330, 0.6000, 0)))
    # Gaiter, lever and knob.
    sx = 0.165
    h0 = float(np.interp(sx, np.array(SPINE)[::-1, 0], np.array(SPINE)[::-1, 1])) - 0.013
    t = L(0, 2 * np.pi, arc_steps(56), False)
    ps = []
    for k in L(0, 1, 16):
        w, l = 0.048 * (1 - k) ** 1.25 + 0.010, 0.066 * (1 - k) ** 1.2 + 0.010
        fold = 1 + 0.075 * np.sin(np.pi * k) * np.sin(5 * t + 7 * k) + 0.03 * np.sin(np.pi * k) * np.sin(9 * t - 11 * k)
        q = np.sign(np.cos(t)) * np.abs(np.cos(t)) ** 0.75, np.sign(np.sin(t)) * np.abs(np.sin(t)) ** 0.75
        ps.append(np.stack([sx + l * q[0] * fold - 0.022 * k, np.full_like(t, h0 + 0.092 * k + 0.004 * np.sin(np.pi * 5 * k)), w * q[1] * fold], -1))
    add("pad", _skin(ps, np.array([sx, h0, 0]), closed=True))
    a, b = np.array([sx - 0.020, h0 + 0.080, 0]), np.array([sx - 0.045, h0 + 0.160, 0])
    add("chrome", tube([a, b], 0.0062, 12))
    kn = lathe([(0.0001, 0.052), (0.012, 0.050), (0.0205, 0.041), (0.0240, 0.028), (0.0210, 0.013), (0.0135, 0.003), (0.0110, -0.004)], n=30)
    add("black", turn(kn, "z", 0.30).move(b - [0, 0.004, 0]))
    marks = [box((x, y, 0), (0.0005, 0.0042, 0.0002), 0.0002, 1) for x in (-0.0065, 0, 0.0065) for y in (0.0042, -0.0042)] + [box((0, 0, 0), (0.0068, 0.0005, 0.0002), 0.0002, 1)]
    add("white", turn(merge(marks).map(lambda p: np.stack([-p[:, 1], p[:, 2] + 0.0513, p[:, 0]], -1)), "z", 0.30).move(b - [0, 0.004, 0]))
    # Switches for the roof, and the handbrake on the passenger's side of the bin.
    for z in (-0.020, 0.012):
        add("black", box((-0.020, 0.5185, z), (0.017, 0.0030, 0.0115), 0.0026, 2))
        add("void", box((-0.020, 0.5215, z), (0.010, 0.0008, 0.0065), 0.0006, 1))
    add("black", tube([(-0.21, 0.560, 0.0985), (-0.10, 0.556, 0.0985), (0.03, 0.548, 0.0985)], 0.0115, 14))
    add("black", tube([(0.030, 0.548, 0.0985), (0.046, 0.547, 0.0985)], 0.0065, 10))
    add("void", box((-0.08, 0.527, 0.0985), (0.135, 0.004, 0.0130), 0.002, 1))
    return out


def _skin(ps, centre, closed=False):
    """Joins rows of points and gives them smooth normals pointing away from `centre`."""
    n = len(ps[0])
    f = []
    for j in range(len(ps) - 1):
        for i in range(n if closed else n - 1):
            a, b = j * n + i, j * n + (i + 1) % n
            f += [(a, b, b + n), (a, b + n, a + n)]
    p = np.concatenate(ps)
    f = np.array(f)
    g = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    if (g * (p[f].mean(1) - centre)).sum() < 0:
        f = f[:, ::-1]
        g = -g
    nn = np.zeros_like(p)
    for k in range(3):
        np.add.at(nn, f[:, k], g)
    m = Mesh(p, unit(nn), f)
    return flat_normals(m, 48)


# -- Doors and sides ---------------------------------------------------------------------
#: The black leaf let into each door, and its lower edge, which is the armrest.
LEAF = [(-0.572, 0.655), (-0.545, 0.700), (-0.470, 0.742), (-0.350, 0.781), (-0.200, 0.809), (-0.040, 0.826), (0.120, 0.834), (0.270, 0.832), (0.390, 0.820), (0.462, 0.796), (0.487, 0.768), (0.470, 0.738), (0.410, 0.700), (0.310, 0.662), (0.180, 0.627), (0.030, 0.602), (-0.140, 0.590), (-0.310, 0.590), (-0.450, 0.600), (-0.540, 0.620)]
_low = np.array(B.curve([(-0.572, 0.640)] + LEAF[-1:10:-1] + [(0.487, 0.755)], 200))


def rest_y(x):
    return np.interp(x, _low[:, 0], _low[:, 1])


def inner_z(x, y):
    """Inside face of the door: a shelf for the arm under the leaf, falling away below, rolling out above."""
    x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float))
    z = 0.708 + 0.050 * ease((y - 0.80) / 0.11) - 0.004 * ease((0.50 - y) / 0.1)
    d = y - rest_y(x)
    reach = 0.052 * ease((x + 0.60) / 0.14) * ease((0.56 - x) / 0.20)
    shelf = np.where(d < 0, np.exp(-((d / 0.075) ** 2)), 1 - ease((d - 0.012) / 0.030))
    dish = 0.010 * ease((d - 0.02) / 0.04) * ease((0.800 - y) / 0.05) * ease((x + 0.55) / 0.1) * ease((0.46 - x) / 0.1)
    z = z - reach * shelf + dish
    # The body closes in ahead of the mirror.
    return np.minimum(z, S.gap_z(x) - 0.034 + 0.5 * np.maximum(0.934 - y, 0))


def studs(at, r, h):
    """Little six-sided bumps facing the cabin, for a pressed or drilled pattern."""
    a = L(0, 2 * np.pi, 6, False)
    one = np.r_[np.stack([r * np.cos(a), r * np.sin(a), 0 * a], -1), [[0, 0, -h]]]
    n = unit(np.r_[np.stack([np.cos(a), np.sin(a), 0 * a - 1.2], -1), [[0, 0, -1.0]]])
    f = np.array([(i, (i + 1) % 6, 6) for i in range(6)])
    at = np.asarray(at, float)
    k = len(at)
    return Mesh((at[:, None] + one).reshape(-1, 3), np.tile(n, (k, 1)), (f + 7 * np.arange(k)[:, None, None]).reshape(-1, 3)).fixed()


def door_cards():
    out = []

    def add(mat, m):
        out.append((mat, RIGHT, m))
        out.append((mat, LEFT, m.mirror()))

    f = lambda k: (lambda x, y: np.stack([x, y, inner_z(x, y) - k], -1))
    way = (0, 0, -1)
    split = [(-0.602, 0.584), (-0.45, 0.584)] + [(x, float(rest_y(x)) - 0.009) for x in L(-0.40, 0.40, 26)] + [(0.450, 0.712), (0.490, 0.728), (0.560, 0.734), (0.690, 0.730)]
    split = B.curve(split, 60)
    red = rounded([(0.655, 0.345), (-0.585, 0.345)], 0, 1)
    low = [tuple(q) for q in rounded([(-0.602, 0.581), (-0.596, 0.350), (0.645, 0.350), (0.692, 0.560), (0.690, 0.727)], [0, 0.045, 0.07, 0.10, 0], 6)]
    red = low + [(x, y - 0.0012) for x, y in split[::-1][1:-1]]
    # Follow the edge of the armrest, and the soft top of the bowl.
    x_ = L(-0.590, 0.680, arc_steps(120))
    edge = [np.stack([x_, rest_y(x_) + d], -1) for d in (-0.075, -0.050, -0.030, -0.016, -0.007, -0.001, 0.005, 0.011, 0.016, 0.022, 0.028, 0.034, 0.040, 0.046, 0.054)]
    pocket = [(0.310 + 0.150 * np.cos(t) - 0.0 * np.sin(t), 0.492 + 0.040 * np.sin(t) + 0.020 * np.cos(t)) for t in L(0, 2 * np.pi, 40, False)]
    dish = [(0.418 + 0.066 * np.cos(t), 0.634 + 0.034 * np.sin(t) + 0.018 * np.cos(t)) for t in L(0, 2 * np.pi, 32, False)]
    grid_y = np.unique(np.r_[L(0.37, 0.56, 9), L(0.570, 0.735, arc_steps(16))])
    xs = L(-0.59, 0.68, arc_steps(44))
    sgn = out_of(f(0), (-0.2, 0.45), way)
    add("trim", panel(f(0.0), red, grid_y, xs, sgn, along=edge, holes=[np.array(pocket), np.array(dish)], gap=0, radius=0.007, depth=0.012, step=0.014))
    up = [(x, y + 0.0012) for x, y in split] + [tuple(q) for q in rounded([(0.690, 0.735), (0.690, 0.80), (0.632, 0.908), (-0.590, 0.915), (-0.604, 0.80), (-0.602, 0.590)], [0, 0.05, 0.02, 0.02, 0.03, 0], 6)][1:-1]
    yy = np.unique(np.r_[L(0.592, 0.70, arc_steps(18)), L(0.71, 0.90, arc_steps(17))])
    add("pad", panel(f(0.0), up, yy, xs, sgn, along=edge, gap=0, radius=0.007, depth=0.012, step=0.014))
    # The leaf's raised rim, and the seam between its two halves.
    q = np.array(B.curve(LEAF + LEAF[:1], arc_steps(120)))[:-1]
    add("black", sweep(f(0.0010)(q[:, 0], q[:, 1]), circle(0.0042, 8), closed=True, shut=True, up=(0, 0, 1)))
    q = np.array([(0.215, 0.832), (0.150, 0.780), (0.085, 0.720), (0.045, 0.665), (0.030, 0.615)])
    q = np.array(B.curve([tuple(a) for a in q], 24))
    add("void", sweep(f(0.0002)(q[:, 0], q[:, 1]), circle(0.0009, 4), shut=True, up=(0, 0, 1)))
    # Fine vertical dimples behind it catch the light like the pressed pattern.
    dots = []
    for i, x in enumerate(np.arange(-0.50, 0.03, 0.0125)):
        for y in np.arange(0.655, 0.815, 0.0125) + (0.00625 if i % 2 else 0):
            top = np.interp(x, [a for a, _ in LEAF[:9]], [b for _, b in LEAF[:9]])
            if y < top - 0.015 and y > rest_y(x) + 0.050 and x < 0.03 + (y - 0.615) * 0.2:
                dots.append(f(0.0002)(np.array(x), np.array(y)))
    add("black", studs(dots, 0.0023, 0.0009))
    # A cup to pull the door by, and the switches ahead of it.
    c = (0.175, float(rest_y(0.175)) + 0.016)
    s = lambda x: float(rest_y(x)) + 0.004
    add("void", box((0.165, s(0.165) + 0.004, 0.672), (0.052, 0.004, 0.017), 0.004, 2))
    slope = np.arctan2(s(0.42) - s(0.29), 0.13)
    for x in (0.285, 0.318, 0.351):
        for z in (0.6640, 0.6840):
            add("black", turn(box((0, 0, 0), (0.0125, 0.0048, 0.0080), 0.0028, 2), "z", slope).move((x, s(x) + 0.0030, z)))
    # The handle in its dish, with an oval pocket below: dark hollows with a lip.
    for loop, deep, mat in ((np.array(dish), 0.020, "trim"), (np.array(pocket), 0.018, "trim")):
        mid = loop.mean(0)
        face_ = f(0.0)(loop[:, 0], loop[:, 1])
        ps = [face_ + [0, 0, 0.0005]] + [np.stack([mid[0] + (loop[:, 0] - mid[0]) * k, mid[1] + (loop[:, 1] - mid[1]) * k, face_[:, 2] + deep * d_], -1) for k, d_ in ((0.965, 0.45), (0.90, 0.85), (0.75, 1.0), (0.40, 1.03), (0.02, 1.03))]
        P = np.array([np.r_[q, q[:1]] for q in ps])
        d1 = np.roll(P[:, :-1], -1, 1) - np.roll(P[:, :-1], 1, 1)
        d1 = np.concatenate([d1, d1[:, :1]], 1)
        n = unit(np.cross(np.gradient(P, axis=0), d1))
        n *= np.where(n[..., 2:] > 0, -1, 1)
        add(mat, rings(list(P), list(n), False))
        add("trim", sweep(face_ + [0, 0, -0.0010], circle(0.0036, 8), closed=True, shut=True, up=(0, 0, 1)))
    hz = float(inner_z(0.418, 0.634))
    lever = subdivided(*_lever(hz), {}, 2)
    add("trim", lever)
    # Speaker behind a pattern of fine bars, and the carpeted kick strip.
    sp = rounded([(0.372, 0.372), (0.628, 0.372), (0.672, 0.545), (0.600, 0.545), (0.520, 0.500)], [0.02, 0.05, 0.03, 0.03, 0.05], 6)
    add("trim", panel(f(0.0035), sp, L(0.38, 0.53, 7), L(0.39, 0.66, 10), sgn, gap=0, radius=0.003, depth=0.005, step=0.014))
    dots = []
    for i, x in enumerate(np.arange(0.500, 0.650, 0.0085)):
        for y in np.arange(0.390, 0.535, 0.0085) + (0.00425 if i % 2 else 0):
            if ((x - 0.580) / 0.062) ** 2 + ((y - 0.452) / 0.068) ** 2 < 1:
                dots.append(f(0.0036)(np.array(x), np.array(y)))
    add("void", studs(dots, 0.0023, 0.0003))
    ks = rounded([(-0.560, 0.367), (0.330, 0.367), (0.380, 0.432), (-0.560, 0.432)], [0.018, 0.018, 0.03, 0.018], 5)
    add("carpet", panel(f(0.0030), ks, L(0.375, 0.425, 4), L(-0.55, 0.36, 14), sgn, gap=0, radius=0.004, depth=0.005, step=0.02))
    # Lock pin.
    add("black", lathe([(0.0001, 0.022), (0.0030, 0.0215), (0.0036, 0.017), (0.0028, 0.010), (0.0030, 0.0)], n=10).move((-0.470, 0.915, 0.760)))
    return out


def _lever(z):
    """A simple cage for the inside handle."""
    v = [(0.452, 0.622, z + 0.006), (0.452, 0.656, z + 0.006), (0.452, 0.656, z - 0.004), (0.452, 0.622, z - 0.004), (0.372, 0.612, z + 0.004), (0.372, 0.632, z + 0.004), (0.372, 0.632, z - 0.012), (0.372, 0.612, z - 0.012)]
    f = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    return v, f


def sides():
    """Trim behind the doors, sills, pillars' feet."""
    out = []
    add = lambda mat, m: out.append((mat, BODY, m.both()))
    way = (0, 0, -1)
    f = lambda x, y: np.stack([x, y, 0.645 + 0.085 * ease((y - 0.70) / 0.20) - 0.04 * ease((-0.95 - x) / 0.3)], -1)
    sg = out_of(f, (-0.8, 0.6), way)
    low = [(-1.32, 0.420), (-0.640, 0.300), (-0.640, 0.640), (-0.800, 0.606), (-1.00, 0.585), (-1.32, 0.575)]
    add("trim", panel(f, low, L(0.32, 0.62, 10), L(-1.3, -0.66, 16), sg, gap=0, radius=0.006, depth=0.015, step=0.03))
    high = [(-1.32, 0.580), (-1.00, 0.590), (-0.800, 0.611), (-0.640, 0.645), (-0.640, 0.925), (-0.90, 0.940), (-1.32, 0.965)]
    # Red above as well, with a black hollow to rest an arm in and two stitched lines along the top.
    bay = rounded([(-1.10, 0.640), (-0.690, 0.655), (-0.690, 0.800), (-0.800, 0.850), (-1.10, 0.840)], [0.03, 0.04, 0.05, 0.06, 0.03], 6)
    add("trim", panel(f, high, L(0.60, 0.95, 14), L(-1.3, -0.66, 18), sg, holes=[bay], gap=0, radius=0.010, depth=0.045, step=0.02))
    hollow = lambda x, y: f(x, y) + np.array([0, 0, 0.040])
    add("pad", panel(hollow, inset(dense(np.array(bay), 0.01), -0.016), L(0.63, 0.86, 8), L(-1.1, -0.68, 12), sg, gap=0, hem=False, step=0.03))
    for h in (0.872, 0.900):
        x = L(-1.15, -0.655, 16)
        add("trim", sweep(f(x, np.full(16, h) - 0.03 * (x + 0.655)) - [0, 0, 0.0004], circle(0.0011, 6), shut=True, up=(0, 0, 1)))
    g = lambda x, z: np.stack([x, 0.935 + 0.03 * np.clip((-0.64 - x) / 0.68, 0, 1), z], -1)
    add("pad", panel(g, [(-1.40, 0.56), (-0.632, 0.700), (-0.632, 0.792), (-1.33, 0.725)], L(0.60, 0.77, 5), L(-1.35, -0.65, 12), out_of(g, (-1, 0.7), (0, 1, 0)), gap=0, radius=0.005, depth=0.02, step=0.03))
    # Door opening: painted sill, a ribbed red cover over it, and the shut pillars.
    x = L(-0.60, 0.70, 10)
    add("paint", sweep(np.stack([x, np.full(10, 0.312), np.full(10, 0.755)], -1), rounded([(-0.065, -0.05), (0.065, -0.05), (0.060, 0.0), (0.03, 0.008), (-0.03, 0.010), (-0.065, 0.004)], 0.008, 3), shut=True))
    add("trim", sweep(np.stack([x, np.full(10, 0.318), np.full(10, 0.692)], -1), rounded([(-0.050, -0.05), (0.044, -0.004), (0.044, 0.006), (0.020, 0.012), (-0.034, 0.012), (-0.050, 0.0)], 0.004, 3), shut=True))
    for k in (-0.018, -0.004, 0.010):
        add("trim", sweep(np.stack([x[1:-1], np.full(8, 0.330), np.full(8, 0.692 + k)], -1), [(-0.0030, -0.001), (0.0030, -0.001), (0.0018, 0.0016), (-0.0018, 0.0016)], shut=True))
    for x0, sg_ in ((0.742, 1), (-0.652, -1)):
        add("paint", box((x0 + sg_ * 0.020, 0.560, 0.752), (0.018, 0.27, 0.046), 0.008, 1))
    # Belts: webbing from the guide at the shoulder down to the sill.
    y = L(0, 1, 16)
    line = np.stack([-0.660 + 0.03 * np.sin(np.pi * y) - 0.02 * y, 0.950 - 0.58 * y, 0.632 - 0.012 * np.sin(np.pi * y)], -1)
    add("black", sweep(line, [(-0.0235, -0.0008), (0.0235, -0.0008), (0.0235, 0.0008), (-0.0235, 0.0008)], shut=True, up=(0, 0, 1)))
    add("black", box((-0.660, 0.946, 0.645), (0.032, 0.012, 0.018), 0.007, 2))
    add("chrome", box((-0.641, 0.640, 0.6195), (0.016, 0.026, 0.0018), 0.0015, 1))
    return out


def carpet():
    out = []
    add = lambda mat, m: out.append((mat, BODY, m))
    # Floor with the tunnel up its middle and the toe-boards rising ahead.
    def floor(x, z):
        t = np.exp(-((z / 0.135) ** 4))
        y = 0.268 + 0.165 * t
        y = y + 0.30 * ease((x - 0.62) / 0.30) * (1 - 0.4 * t)
        y = y + 0.16 * ease((-0.47 - x) / 0.10) * (1 - t)
        return np.stack([x, y, z], -1)
    m = grid(floor, L(-0.98, 0.93, arc_steps(44)), L(-0.70, 0.70, arc_steps(40)))
    add("boot", m if m.n[:, 1].mean() > 0 else Mesh(m.p, -m.n, m.f).fixed())
    # Bulkheads.
    w = lambda z, y: np.stack([np.full_like(z, 0.86), y, z], -1)
    add("void", grid(w, L(-0.60, 0.60, 5), L(0.4, 0.93, 4), out_of(w, (0, 0.6), (-1, 0, 0))))
    w = lambda z, y: np.stack([-1.04 - 0.35 * (y - 0.55), y, z], -1)
    add("boot", grid(w, L(-0.70, 0.70, 9), L(0.30, 0.95, 5), out_of(w, (0, 0.6), (1, 0, 0))))
    w = lambda x, z: np.stack([x, 0.940 + 0.06 * np.clip((-1.05 - x) / 0.55, 0, 1), z * (1 - 0.32 * np.clip((-1.30 - x) / 0.33, 0, 1) ** 2)], -1)
    add("boot", grid(w, L(-1.625, -1.03, 9), L(-0.70, 0.70, 11), out_of(w, (-1.2, 0), (0, 1, 0))))
    # Kick panels beside the feet.
    for s in (1, -1):
        w = lambda x, y, s=s: np.stack([x, y, s * np.minimum(0.700, S.gap_z(x) - 0.050)], -1)
        add("trim", grid(w, L(0.62, 0.86, 6), L(0.28, 0.84, 6), out_of(w, (0.7, 0.5), (0, 0, -s))))
    for s in (1, -1):
        g = lambda x, z, s=s: floor(x, z) + [0, 0.007, 0]
        o = rounded([(0.02, s * 0.16), (0.60, s * 0.16), (0.60, s * 0.58), (0.02, s * 0.60)], 0.04, 5)
        add("boot", panel(g, o, np.sort(s * L(0.18, 0.58, 8)), L(0.04, 0.58, 10), out_of(g, (0.3, s * 0.4), (0, 1, 0)), gap=0, radius=0.004, depth=0.004, step=0.03))
    # Pedals.
    for z, h in ((-0.475, 0.030), (-0.365, 0.034), (-0.250, 0.042)):
        c = np.array([0.655, 0.445, z])
        add("rubber", turn(box((0, 0, 0), (0.007, h, 0.030 if z < -0.3 else 0.021), 0.005, 2), "z", 0.55).move(c))
        add("void", tube([c + [0.012, 0.0, 0], c + [0.10, 0.09, 0], c + [0.13, 0.24, 0]], 0.007, 8))
    return out


def outside_wells(mat, owner, m):
    """Without what lies inside the rear wheel wells, where only someone behind the wheel could see it."""

    def lost(p):
        r = np.hypot(p[:, 0] + 1.263, p[:, 1] - 0.33)
        a = np.abs(p[:, 2])
        return (a > 0.47) & (r < 0.350) | (a > 0.702) & (r < 0.40)

    p, n, f = m.p, m.n, m.f
    for _ in range(4):
        # Quarter the triangles that lie partly inside, unless they are small.
        k = np.stack([lost(p[f].mean(1)), *(lost(p[f[:, i]]) for i in range(3))])
        size = np.max([np.linalg.norm(p[f[:, i]] - p[f[:, i - 1]], axis=1) for i in range(3)], 0)
        cut = k.any(0) & ~k.all(0) & (size > 0.012)
        if not cut.any():
            break
        a, b, c = f[cut].T
        o, w = len(p), len(a)
        p = np.r_[p, (p[a] + p[b]) / 2, (p[b] + p[c]) / 2, (p[c] + p[a]) / 2]
        n = np.r_[n, unit(n[a] + n[b]), unit(n[b] + n[c]), unit(n[c] + n[a])]
        ab, bc, ca = (o + w * i + np.arange(w) for i in range(3))
        f = np.r_[f[~cut], np.c_[a, ab, ca], np.c_[ab, b, bc], np.c_[ca, bc, c], np.c_[ab, bc, ca]]
    return mat, owner, Mesh(p, n, f[~lost(p[f].mean(1))])


def build():
    lining = rear_seat() + sides()
    return front_seat(1) + front_seat(-1) + [outside_wells(*q) for q in lining] + steering() + column() + dashboard() + console() + door_cards() + carpet()

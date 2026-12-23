"""Bodywork: every panel cut from the skin in surf.py, with real gaps between them."""
import numpy as np
import surf as S
from kit import *
from surf import side, side_v, hood, deck, SHOULDER

L = np.linspace


def on_side(pts):
    """Outline points given as (x, height), turned into (x, v) on the side."""
    p = np.asarray(pts, float)
    return [(float(x), float(v)) for x, v in zip(p[:, 0], side_v(p[:, 0], p[:, 1]))]


def curve(pts, n=40):
    return [tuple(map(float, q)) for q in S.path(pts)(L(0, 1, n))]


def rows():
    """v lines on the side: close together at the crease and over the shoulder."""
    return np.r_[np.arange(-0.56, -0.17, 0.020), np.arange(-0.17, -0.05, 0.0085), np.arange(-0.05, 0, 0.018), L(0.004, SHOULDER - 0.004, 20)]


# -- Lamp outlines ---------------------------------------------------------------------
# Each is (metres round the face from the middle of the car, height), read off two photographs.
HEADLAMP = [(0.3055, 0.5925), (0.3120, 0.6060), (0.3235, 0.6225), (0.3455, 0.6470), (0.3790, 0.6705), (0.4180, 0.6875), (0.4560, 0.6975), (0.5120, 0.7065), (0.5780, 0.7120), (0.6400, 0.7120), (0.7300, 0.7090), (0.8450, 0.7015), (0.9110, 0.6910), (0.9460, 0.6800), (0.9620, 0.6710), (0.9740, 0.6550), (0.9740, 0.6250), (0.9660, 0.6040), (0.9540, 0.5935), (0.9250, 0.5910), (0.8600, 0.5880), (0.8080, 0.5850), (0.7480, 0.5810), (0.6840, 0.5795), (0.6200, 0.5795), (0.5600, 0.5805), (0.4450, 0.5810), (0.3450, 0.5820), (0.3170, 0.5850)]
TAIL_PANEL = [(0.4110, 0.7655), (0.4140, 0.8170), (0.4205, 0.8605), (0.4310, 0.8940), (0.4500, 0.9210), (0.4800, 0.9365), (0.5180, 0.9425), (0.5800, 0.9425), (0.6820, 0.9380), (0.7450, 0.9270), (0.8020, 0.9070), (0.8370, 0.8835), (0.8710, 0.8460), (0.9150, 0.7870), (0.9600, 0.7205)]
JOINT, FOOT = 8, len(TAIL_PANEL) - 1

nose_m = S.metric(S.nose, S.nose_plan)
tail_m = S.metric(S.tail, S.tail_plan)


def face_xy(face, pts):
    p = face(np.array([q[0] for q in pts]), np.array([q[1] for q in pts]))
    return [(float(x), float(y)) for x, y in p[:, :2]]


# -- Shut lines on the side, (x, height), from the top down ---------------------------------
SILL = 0.291
DOOR_REAR = [(-0.632, 0.951), (-0.642, 0.897), (-0.649, 0.840), (-0.652, 0.782), (-0.6522, 0.722), (-0.6495, 0.660), (-0.6435, 0.599), (-0.6350, 0.538), (-0.6245, 0.479), (-0.6130, 0.420), (-0.6010, 0.357), (-0.5930, 0.322)]
DOOR_FRONT = [(0.6630, 0.896), (0.6900, 0.879), (0.7120, 0.857), (0.7340, 0.811), (0.7435, 0.753), (0.7465, 0.694), (0.7472, 0.633), (0.7472, 0.572), (0.7463, 0.511), (0.7450, 0.449), (0.7410, 0.388), (0.7320, 0.338)]
SCOOP = [(-0.876, 0.636), (-0.864, 0.6455), (-0.780, 0.6440), (-0.697, 0.6410), (-0.6775, 0.624), (-0.666, 0.537), (-0.6525, 0.467), (-0.6700, 0.4445), (-0.716, 0.4525), (-0.768, 0.4840), (-0.821, 0.5270), (-0.856, 0.5800)]
SLOT = [(-0.8260, 0.6100), (-0.8060, 0.5790), (-0.7800, 0.5450), (-0.7530, 0.5150), (-0.7270, 0.4910)]


def door_line(pts, foot):
    """A shut line with its rounded lower corner, as (x, v)."""
    top = curve(on_side(pts), 44)
    x0, d = pts[-1][0], np.sign(foot - pts[-1][0])
    y0 = pts[-1][1]
    bend = [(x0 + d * 0.029 * (1 - np.cos(a)) + d * 0.0035, y0 - (y0 - SILL) * np.sin(a)) for a in L(0.25, np.pi / 2, 7)]
    return top + on_side(bend)


def scoop_depth(x, y):
    """The hollow behind each door: deepest at the slot, rising to nothing at the door."""
    line = np.array(curve(SLOT, 24))
    d = np.gradient(line, axis=0)
    d /= np.linalg.norm(d, axis=1)[:, None]
    q = np.stack([x, y], -1)[..., None, :] - line
    i = np.argmin((q**2).sum(-1), -1)
    q = np.take_along_axis(q, i[..., None, None], -2)[..., 0, :]
    t = d[i]
    ahead = q[..., 1] * t[..., 0] - q[..., 0] * t[..., 1]
    along = i / 23 + (q * t).sum(-1) / 0.155
    ends = S.smooth(along / 0.12) * S.smooth((1.10 - along) / 0.34)
    fall = 1 - S.smooth(ahead / 0.118)
    roof = S.smooth((0.6335 - y) / 0.022)
    return np.where(ahead > 0, 0.034 * ends * fall * roof, 0.0)


def shell(fn, uv, thick=0.002):
    return fn


def panels():
    """All painted panels. Returns {name: mesh} for the right side and the middle."""
    out = {}
    rs = rows()
    front, rear = door_line(DOOR_FRONT, 0.60), door_line(DOOR_REAR, -0.50)

    # Door. Its top runs up under the belt moulding.
    o = front + rear[::-1] + [(x, SHOULDER + 0.004) for x in L(-0.62, 0.65, 40)]
    handle = rounded(on_side([(-0.522, 0.762), (-0.522, 0.812), (-0.352, 0.812), (-0.352, 0.762)]), [0.022, 0.010, 0.010, 0.022], 8)
    lock = np.array(on_side([(-0.568 + 0.0125 * np.cos(t), 0.792 + 0.0125 * np.sin(t)) for t in L(0, 2 * np.pi, 20, False)]))
    out["door"] = panel(side, o, rs, np.arange(-0.70, 0.80, 0.030), holes=[handle, lock], depth=0.020, skirt=True)

    # Front wing: door, cowl, bonnet gap, lamp, bumper seam, wheel, sill.
    lamp = curve(HEADLAMP, 200)
    u = np.array(lamp)
    outer = [q for q in lamp if q[0] > 0.655 and (q[1] > 0.64 or q[0] > 0.955)]
    line = on_side(face_xy(nose_m, outer[::4]))
    line = [q for q in line if q[0] < 2.088]
    arch = [(float(x), float(y)) for x, y in S.FRONT_ARCH(L(0, 1, arc_steps(60)))]
    arch = [q for q in arch if q[1] > SILL and not (q[0] > 1.3 and q[1] < 0.6035)]
    top = [(x, SHOULDER) for x in np.r_[np.arange(0.70, 2.07, 0.03), 2.094]]
    seam = on_side([(1.915, 0.5990), (1.85, 0.6010), (1.75, 0.6020), (1.65, 0.6025)])
    o = front[::-1] + top + line + seam + on_side(arch[::-1]) + on_side([(0.88, SILL), (0.77, SILL)])
    cols = np.r_[np.arange(0.62, 0.90, 0.030), np.arange(0.90, 1.70, 0.022), np.arange(1.70, 2.12, 0.016)]
    out["wing"] = panel(side, o, rs, cols, depth=0.024, along=[np.array(on_side(ring(S.FRONT_ARCH, k, SILL))) for k in (0.004, 0.012, 0.022)], skirt=True)

    # Quarter panel: door to tail lamp. The scoop is one piece let into it.
    edge = on_side(face_xy(tail_m, curve(TAIL_PANEL[JOINT:], 40)))
    arch = [(float(x), float(y)) for x, y in S.REAR_ARCH(L(0, 1, arc_steps(60)))]
    arch = [q for q in arch if q[1] > SILL and not (q[0] < -1.3 and q[1] < 0.6570)]
    seam = on_side(curve([(-1.861, 0.7170), (-1.838, 0.6950), (-1.800, 0.6745), (-1.740, 0.6635), (-1.65, 0.6590), (-1.505, 0.6570)], 24))
    o = rear + on_side([(-0.68, SILL), (-0.80, SILL)]) + on_side(arch[::-1]) + seam[::-1] + edge[::-1] + [(x, SHOULDER) for x in np.r_[-2.0505, np.arange(-2.035, -0.64, 0.028)]]
    scoop = on_side(curve(SCOOP + SCOOP[:1], 70)[:-1])
    fuel = np.array(on_side([(-1.766 + 0.079 * np.cos(t), 0.781 + 0.079 * np.sin(t)) for t in L(0, 2 * np.pi, 64, False)]))
    cols = np.sort(np.r_[np.arange(-0.60, -0.90, -0.026), np.arange(-0.90, -1.66, -0.022), np.arange(-1.66, -2.09, -0.018)])
    lips = [np.array(on_side(ring(S.REAR_ARCH, k, SILL))) for k in (0.004, 0.012, 0.022)]
    out["quarter"] = panel(side, o, rs, cols, holes=[scoop, fuel], depth=0.004, along=lips, skirt=True)
    out["quarter_left"] = panel(side, o, rs, cols, holes=[scoop], depth=0.004, along=lips, skirt=True)
    out["fuel"] = panel(side, fuel, rs, np.arange(-1.85, -1.68, 0.018), depth=0.012, skirt=True)

    def hollow(x, v):
        p = side(x, v)
        return p - np.stack([0 * x, 0 * x, scoop_depth(p[..., 0], p[..., 1])], -1)

    c = np.array(curve(SLOT, 30))
    d = np.gradient(c, axis=0)
    d /= np.linalg.norm(d, axis=1)[:, None]
    # The line the hollow is measured from lies along the slot's rear edge.
    wide = 0.0105 * np.sin(np.linspace(0.15, np.pi - 0.05, 30)) ** 0.6
    slot = np.r_[c + d[:, ::-1] * [1, -1] * 0.0006, (c - d[:, ::-1] * [1, -1] * wide[:, None])[::-1]]
    fine = 0.0065
    out["scoop"] = panel(hollow, scoop, np.arange(-0.36, -0.08, fine), np.arange(-0.90, -0.64, fine), holes=[on_side(slot)], depth=0.012, gap=0.0040, radius=0.0022, step=0.006, skirt=True)

    # Bonnet. Its nose follows the top of the grille and of the lamps.
    out["bonnet"], out["vents"] = bonnet()
    out["bootlid"], out["applique"] = bootlid()
    out["bumper_front"], out["bumper_rear"], out["valance"] = front_cover(), *rear_cover()
    return out


def ring(path_, off, low):
    """A wheel opening moved outwards by a little, for points that follow its lip."""
    t = L(0, 1, arc_steps(70))
    p = path_(t)
    d = path_(t + 1e-4) - path_(t - 1e-4)
    d /= np.linalg.norm(d, axis=1)[:, None]
    q = p + np.stack([-d[:, 1], d[:, 0]], -1) * (0.0035 + off)
    return [tuple(r) for r in q if r[1] > low + 0.004]


def hood_uv(x, z):
    """(s, t) on the bonnet for a place in plan."""
    s = L(0, 1, 900)
    t = 0.5
    k = 0.5
    for _ in range(12):
        q = hood(s, np.full(900, t))
        k = float(np.interp(x, q[:, 0], s))
        t = float(np.clip(z / S.hood_edge(k)[2], -1.05, 1.05))
    return k, t


def hood_uv_y(y, z):
    """(s, t) near the nose for a height and z."""
    s = L(0.72, 1, 700)
    t = z / 0.62
    k = 0.95
    for _ in range(10):
        q = hood(s, np.full(700, t))
        k = float(np.interp(-y, -q[:, 1], s))
        t = float(np.clip(z / S.hood_edge(k)[2], -1.05, 1.05))
    return k, t


VENT = (1.205, 0.528)


def bonnet():
    top = [q for q in curve(HEADLAMP, 240) if q[1] > 0.6855 and q[0] < 0.66]
    lamp = [(float(p[2]), float(p[1])) for p in nose_m(np.array([q[0] for q in top]), np.array([q[1] + 0.0008 for q in top]))]
    lead = [(z, 0.6855) for z in L(0, 0.375, 9)] + [q for q in lamp if q[0] > 0.385 and q[0] < 0.612]
    half = [hood_uv_y(y, z) for z, y in lead]
    rear = [hood_uv(x, z) for x, z in curve([(0.972, 0.625), (0.968, 0.602), (0.953, 0.572), (0.926, 0.540), (0.905, 0.500), (0.900, 0.450), (0.906, 0.380), (0.916, 0.250), (0.921, 0.120), (0.922, 0.0)], 40)]
    rear[0] = (rear[0][0], 1.0)
    o = half + [(hood_uv_y(0.7145, 0.6165)[0], 1.0)] + [(s, 1.0) for s in L(0.93, 0.12, 30)] + rear
    o = o + [(s, -t) for s, t in o[::-1][1:-1]]
    # A shallow teardrop let into each shoulder, with a black slot at its back.
    vx, vz = VENT
    vent = np.array([hood_uv(vx + 0.118 * np.cos(a), vz + 0.030 * np.sin(a) * (1 - 0.25 * np.cos(a)) - 0.12 * 0.118 * np.cos(a)) for a in L(0, 2 * np.pi, 56, False)])
    r = np.array([0.60, 0.70, 0.76, 0.80, 0.84, 0.87, 0.90, 0.93, 0.96, 0.985])
    ts = np.unique(np.r_[-r, L(-0.55, 0.55, 23), r])
    ss = np.r_[L(0.02, 0.70, 32), L(0.715, 0.998, 34)]
    fn = lambda s, t: hood(s, t)
    b = panel(fn, o, ts, ss, out=-1, scale=(1.5, 0.62), holes=[vent, vent * [1, -1]], depth=0.018, radius=0.0036, skirt=True)

    def bulge(s, t):
        p = hood(s, t)
        q = (np.abs(p[..., 2]) - vz + 0.12 * (p[..., 0] - vx)) / 0.030
        a = (p[..., 0] - vx) / 0.118
        near = np.clip(1 - a * a - q * q, 0, 1)
        lift = 0.0062 * near**0.8 * S.smooth((a + 0.75) / 1.1) - 0.0125 * S.smooth((0.02 - a) / 0.50) * S.smooth(near / 0.42)
        return p + np.stack([0 * lift, lift, 0 * lift], -1)

    c = vent.mean(0)
    hole = np.array([hood_uv(vx - 0.034 + 0.035 * np.cos(a), vz + 0.004 + 0.0085 * np.sin(a) - 0.004 * np.cos(a)) for a in L(0, 2 * np.pi, 30, False)])
    grid_s, grid_t = L(vent[:, 0].min(), vent[:, 0].max(), 34), L(vent[:, 1].min(), vent[:, 1].max(), 18)
    v = panel(bulge, vent, grid_t, grid_s, out=-1, scale=(1.5, 0.62), holes=[hole], depth=0.010, gap=0.0024, radius=0.0014, step=0.006, skirt=True)
    return b, v


def deck_s(x=None, y=None, t=0.0):
    s = L(0, 1, 1200)
    q = deck(s, np.full(1200, t))
    return float(np.interp(-x, -q[:, 0], s)) if y is None else float(np.interp(-y, -q[600:, 1], s[600:]))


CHMSL = 0.9905
PLATE = dict(top=0.8790, bottom=0.7135, half=0.176)


def lid_edge():
    """Where the boot lid meets the lamp panel: (z, height) from the joint down to the bumper."""
    p = tail_m(np.array([q[0] for q in TAIL_PANEL[: JOINT + 1]] + []), np.array([q[1] for q in TAIL_PANEL[: JOINT + 1]]))
    pts = [(float(z), float(y)) for _, y, z in p][::-1]
    return curve(pts + [(0.4115, 0.7220)], 60)


def bootlid():
    ed = lid_edge()

    def uv(z, y):
        t = z / 0.70
        for _ in range(6):
            s = deck_s(y=y, t=t)
            t = z / float(S.deck_edge(s)[2])
        return s, t

    rear = [uv(z, y) for z, y in ed]
    bottom = [uv(z, y) for z, y in ((0.30, 0.7215), (0.205, 0.7215), (0.192, 0.7180), (0.182, 0.7120), (0.0, 0.7115))]
    top = [(deck_s(x=-1.655 + 0.068 * float(S.smooth((t - 0.30) / 0.45)), t=t), t) for t in L(0, 0.994, 18)]
    sides = [(deck_s(x=x, t=1.0), 1.0) for x in np.r_[np.arange(-1.68, -2.02, -0.03), -2.045]] + [(deck_s(y=y, t=0.995), 0.995) for y in (0.985, 0.968, 0.952)]
    half = top + sides + rear + bottom
    o = half + [(s, -t) for s, t in half[::-1][1:-1]]
    zs = lambda z: z / 0.695
    stop = rounded([uv(z, y) for z, y in ((-0.131, CHMSL - 0.0105), (-0.118, CHMSL + 0.0115), (0.118, CHMSL + 0.0115), (0.131, CHMSL - 0.0105))], [0.006, 0.020, 0.020, 0.006])
    sc = (float(np.linalg.norm(np.diff(deck(L(0, 1, 400), 0.0), axis=0), axis=1).sum()), 0.70)
    # The licence plate's own panel, across the middle of the lid.
    app = [(0.0, 0.9200), (0.150, 0.9190), (0.262, 0.9150), (0.300, 0.9070), (0.3240, 0.8880), (0.3335, 0.8550), (0.3355, 0.8200), (0.3340, 0.7700), (0.3310, 0.7215)]
    app = curve(app, 40)
    ah = [uv(z, y) for z, y in app] + bottom[1:]
    plate = np.array(ah + [(s, -t) for s, t in ah[::-1][1:-1]])
    ts = np.unique(np.r_[L(-0.985, 0.985, 57)])
    ss = np.r_[L(0.05, 0.62, 24), L(0.635, 0.998, 40)]
    fn = lambda s, t: deck(s, t)
    # The lid comes away round the panel: cut it out of the outline from below.
    k = np.argmin(np.abs(np.array(app)[:, 1] - 0.7215))
    cut = half[: len(top) + len(sides) + len(rear)] + [uv(0.3315, 0.7215)] + [uv(z, y) for z, y in app[::-1]][1:]
    lid = cut + [(s, -t) for s, t in cut[::-1][1:-1]]
    a = panel(fn, lid, ts, ss, out=1, holes=[stop], scale=sc, depth=0.018, radius=0.0034, skirt=True)
    # In it, a hollow with sloping ends and a sharp brow over the plate.
    h = PLATE["top"]
    brow = [uv(z, y) for z, y in ((0.286, 0.7225), (0.286, h - 0.022), (0.262, h), (0.0, h))]
    notch = [uv(z, y) for z, y in ((0.0, h), (0.150, h), (0.250, h), (0.279, h - 0.010), (0.290, h - 0.036), (0.291, 0.800), (0.2905, 0.7215))]
    around = [uv(z, y) for z, y in app] + notch[::-1]
    b = panel(fn, around + [(s, -t) for s, t in around[::-1][1:-1]], ts, ss, out=1, scale=sc, depth=0.004, gap=0.0036, radius=0.0026, skirt=True)

    def pan(z, y):
        """Floor of the hollow."""
        r = np.stack([deck(np.array([uv(0.0, q)[0] for q in np.atleast_1d(y)]), 0.0)], 0)
        return r

    yy = np.r_[L(0.7115, h - 0.004, 14), h + 0.004]
    zz = np.r_[L(0, 0.170, 8), L(0.176, 0.292, 14)]
    base = np.array([[deck(*uv(z, y))[0] for z in zz] for y in yy])
    dip = 0.036 * S.smooth((0.291 - zz) / 0.112)
    P = np.stack([base + dip, np.repeat(yy[:, None], len(zz), 1), np.repeat(zz[None], len(yy), 0)], -1)
    n = np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0))
    n = unit(n) * np.where(unit(n)[..., :1] > 0, -1, 1)
    w = len(zz)
    f = [(j * w + i, j * w + i + 1, j * w + w + i + 1) for j in range(len(yy) - 1) for i in range(w - 1)] + [(j * w + i, j * w + w + i + 1, j * w + w + i) for j in range(len(yy) - 1) for i in range(w - 1)]
    floor = Mesh(P.reshape(-1, 3), n.reshape(-1, 3), f).fixed().both()
    # The brow's underside, from the lip back to the floor.
    e0 = np.array([deck(*uv(z, h + 0.002)) for z in zz])
    e1 = np.stack([e0[:, 0] + dip + 0.002, np.full(w, h + 0.002), zz], -1)
    under = rings([e0, e1], [np.tile([0, -1.0, 0], (w, 1))] * 2, False).both()
    m = b + floor + under
    m.skirt = b.skirt
    return a, m


def cover(front, outline, holes, vs, us, **kw):
    fn = S.bumper(front)
    plan = S.front_plan if front else S.rear_plan
    prof = S._front_mid if front else S._rear_mid
    return panel(fn, outline, vs, us, out=1 if front else -1, holes=holes, scale=(plan.length, prof.length), **kw)


def both_ways(half):
    """An outline from the middle of the car round and back, mirrored."""
    return half + [(-u, v) for u, v in half[::-1][1:-1]]


#: The grille's mouth and the openings under the bumper, (z, height) on the front cover, and
#: the edges, further in, that the paint rolls back to.
MOUTH = [(0.0, 0.5660), (0.050, 0.5670), (0.106, 0.5690), (0.148, 0.5725), (0.190, 0.5800), (0.221, 0.5915), (0.2487, 0.6105), (0.2716, 0.6325), (0.2880, 0.6580), (0.2980, 0.6870)]
GRILLE = [(0.0, 0.6190), (0.050, 0.6195), (0.100, 0.6210), (0.143, 0.6240), (0.178, 0.6310), (0.206, 0.6405), (0.231, 0.6530), (0.251, 0.6660), (0.268, 0.6790), (0.280, 0.6900)]
INTAKE = [(0.0, 0.3830), (0.160, 0.3830), (0.300, 0.3835), (0.3980, 0.3840), (0.4080, 0.3780), (0.4010, 0.3600), (0.3800, 0.3380), (0.3480, 0.3170), (0.3070, 0.3060), (0.2500, 0.3010), (0.1400, 0.2975), (0.0, 0.2960)]
FOG = [(0.4640, 0.3850), (0.5700, 0.3860), (0.6600, 0.3880), (0.6920, 0.3870), (0.6900, 0.3700), (0.6660, 0.3510), (0.6390, 0.3355), (0.5980, 0.3240), (0.5400, 0.3280), (0.4800, 0.3370), (0.4560, 0.3480), (0.4480, 0.3650), (0.4500, 0.3800)]


def on_cover(front, pts):
    q = [S.bumper_uv(front, z, y) for z, y in pts]
    return [(0.0 if z == 0 else u, v) for (u, v), (z, _) in zip(q, pts)]


def front_cover():
    end = float(np.interp(-1.60, -S.front_plan(L(0, 1, 2000))[:, 0], L(0, 1, 2000)))
    vy = lambda u, y: float(np.interp(-y, -S.bumper(True)(np.full(400, u), L(0, 1, 400))[:, 1], L(0, 1, 400)))
    # Top edge: the mouth, up between grille and lamp, along under the lamp, back along the wing.
    lamp = [q for q in curve(HEADLAMP, 300)]
    k = int(np.argmin([abs(q[0] - 0.40) + 5 * max(0, 0.66 - q[1]) for q in lamp]))
    inner = [q for q in lamp if q[0] < 0.405 and q[1] > 0.586]
    inner = sorted(inner, key=lambda q: -q[1])
    lower = sorted([q for q in lamp if q[1] < 0.5935 and q[0] > 0.30], key=lambda q: q[0])
    pts = nose_m(np.array([q[0] for q in inner + lower]), np.array([q[1] for q in inner + lower]))
    up = on_cover(True, [(0.2980, 0.6870), (0.330, 0.6850), (0.372, 0.6835)] + [(float(p[2]), float(p[1])) for p in pts[::3]])
    # Behind the lamp the seam runs level to the wheel.
    u1 = up[-1][0]
    back = [(u, vy(u, 0.5985 + 0.004 * S.smooth((u - u1) / 0.08))) for u in L(u1 + 0.006, end, 12)]
    arch = [(float(x), float(y)) for x, y in S.FRONT_ARCH(L(0.5, 1, arc_steps(60))) if y < 0.600]
    ux = lambda x: float(np.interp(-x, -S.front_plan(L(0, 1, 2000))[:, 0], L(0, 1, 2000)))
    side_ = [(ux(x), vy(ux(x), y)) for x, y in arch if y > 0.262]
    bottom = [(u, 0.985) for u in L(ux(1.71), 0, 30)]
    half = on_cover(True, MOUTH) + up[1:] + back + side_ + bottom
    fog = on_cover(True, curve(FOG + FOG[:1], 50)[:-1])
    intake = on_cover(True, INTAKE)
    holes = [both_ways(intake), fog, [(-u, v) for u, v in fog]]
    us = np.r_[L(0, 0.30, 12), L(0.32, 0.75, 34), L(0.77, 0.99, 14)]
    us = np.unique(np.r_[-us, us])
    vs = np.r_[L(0.02, 0.30, 14), L(0.31, 0.46, 18), L(0.47, 0.99, 34)]
    return cover(True, both_ways(half), holes, vs, us, depth=0.014, gap=0.0002, radius=0.0050, step=0.011, skirt=True, bare=lambda p: ((p[:, 1] < 0.3815) & (p[:, 0] > 2.0)) | ((np.abs(p[:, 2]) < 0.294) & (p[:, 1] > 0.5)))


def roll(front, edge, inner, back, n=9):
    """Paint turning in from an opening's edge, up or down to a second edge `back` metres behind it."""
    a, b = np.array(curve(edge, arc_steps(60))), np.array(curve(inner, arc_steps(60)))
    fn = S.bumper(front)
    uv = np.array([S.bumper_uv(front, z, y) for z, y in a])
    p, nn, _, _ = surface(fn, uv)
    nn = nn * (1 if front else -1)
    # From just inside the rounded edge of the cover.
    p = p - nn * 0.0050
    sg = 1 if front else -1
    q = np.stack([p[:, 0] - sg * back, b[:, 1], b[:, 0]], -1)
    ps = []
    for t in L(0, 1, n):
        # Leaves the edge square to the face, then runs along to the inner line.
        f = 1 - (1 - t) ** 1.7
        w = np.stack([np.full(len(p), f), np.full(len(p), t**1.25), np.full(len(p), t**1.1)], -1)
        ps.append(p + (q - p) * w)
    ps = np.array(ps)
    d1, d2 = np.gradient(ps, axis=1), np.gradient(ps, axis=0)
    n_ = unit(np.cross(d1, d2))
    mid = np.array([0, a[:, 1].mean(), 0])
    n_ *= np.where((n_ * np.array([sg * 1.0, 0.6, 0])).sum(-1).mean() < 0, -1, 1)
    return rings(list(ps), list(n_), False)


def openings():
    """What lies inside the front cover's holes."""
    paint = roll(True, MOUTH, GRILLE, 0.034).both()
    # The intake's floor climbs to a narrow slit under the bumper, split by one thin post.
    paint += roll(True, INTAKE[4:], [(0.3320, 0.3800), (0.3270, 0.3770), (0.3100, 0.3720), (0.2850, 0.3680), (0.2500, 0.3650), (0.2000, 0.3630), (0.1000, 0.3610), (0.0, 0.3600)], 0.080).both()
    x = float(S.bumper(True)(*S.bumper_uv(True, 0, 0.383))[0])
    paint += box((x - 0.045, 0.366, 0), (0.030, 0.026, 0.0052), 0.004)
    void = box((x - 0.150, 0.366, 0), (0.070, 0.045, 0.40), 0.004)
    f = FOG[3:] + FOG[:1]
    paint += roll(True, f, [(0.6480, 0.3840), (0.6460, 0.3730), (0.6330, 0.3610), (0.6150, 0.3540), (0.5880, 0.3500), (0.5450, 0.3510), (0.5000, 0.3540), (0.4830, 0.3580), (0.4740, 0.3660), (0.4720, 0.3760), (0.4760, 0.3850)], 0.036).both()
    black = Mesh()
    for y in L(0.350, 0.392, 6):
        p = [S.bumper(True)(*S.bumper_uv(True, z, 0.385)) - np.array([0.044, 0, 0]) for z in L(0.455, 0.665, 8)]
        line = np.array(p) * [1, 0, 1] + [0, y, 0]
        black += sweep(line, rounded([(-0.004, -0.0022), (0.004, -0.0022), (0.004, 0.0022), (-0.004, 0.0022)], 0.0015, 2), shut=True)
        line = line - [0.010, 0, 0]
        void += sweep(line, [(-0.001, -0.007), (0.001, -0.007), (0.001, 0.007), (-0.001, 0.007)], shut=True).both()
    return [("paint", paint), ("black", black.both()), ("void", void)]


VALANCE = 0.4060


def rear_cover():
    lengths = L(0, 1, 2000)
    px = S.rear_plan(lengths)
    ux = lambda x: float(np.interp(x, px[:, 0], lengths))
    fn = S.bumper(False)
    vy = lambda u, y: float(np.interp(-y, -fn(np.full(400, u), L(0, 1, 400))[:, 1], L(0, 1, 400)))
    top = [(u, 0.012) for u in L(0, ux(-2.16), 20)] + [(u, vy(u, float(np.interp(-u, [-ux(-1.905), -ux(-2.13)], [0.7175, 0.7290])))) for u in L(ux(-2.13), ux(-1.905), 10)]
    seam = curve([(-1.880, 0.7060), (-1.838, 0.6900), (-1.800, 0.6715), (-1.740, 0.6605), (-1.65, 0.6560), (-1.530, 0.6540)], 22)
    arch = [(float(x), float(y)) for x, y in S.REAR_ARCH(L(0, 0.5, arc_steps(60))) if y < 0.650][::-1]
    behind = [(ux(x), vy(ux(x), y)) for x, y in seam + arch if y > 0.318]
    foot = [(u, 0.965) for u in L(ux(-1.67), ux(-2.05), 12)]
    # The lower insert between the tailpipes.
    low = curve([(0.0, VALANCE), (0.30, VALANCE - 0.001), (0.52, VALANCE - 0.004), (0.590, VALANCE - 0.010), (0.632, 0.3780), (0.6600, 0.3460), (0.6700, 0.3330)], 30)
    lowuv = [S.bumper_uv(False, z, y) for z, y in low] + [(ux(-2.17), 0.985)]
    half = top + behind + foot + lowuv[::-1]
    us = np.r_[L(0, 0.30, 14), L(0.32, 0.66, 32), L(0.68, 0.99, 18)]
    us = np.unique(np.r_[-us, us])
    vs = np.r_[L(0.01, 0.40, 26), L(0.415, 0.99, 34)]
    m = cover(False, both_ways(half), [], vs, us, depth=0.014, gap=0.0036, radius=0.0034, step=0.011, skirt=True)
    under = lowuv + [(u, 0.99) for u in L(ux(-2.17), 0, 14)][1:]
    v = cover(False, both_ways(under), [], vs, us, depth=0.012, gap=0.0040, radius=0.0030, step=0.012, skirt=True)
    return m, v


def rocker():
    """The moulded skirt under the door, turned up ahead of it towards the front wheel."""
    x = np.r_[L(-0.866, -0.80, 5), L(-0.75, 0.70, arc_steps(16)), L(0.74, 0.905, arc_steps(12))]
    rise = 0.112 * S.smooth((x - 0.765) / 0.135) ** 1.6
    prof = [(-0.060, 0.296), (-0.0420, 0.2945), (-0.0220, 0.2905), (-0.0085, 0.2830), (-0.0015, 0.2720), (0.0, 0.2580), (-0.0020, 0.2440), (-0.0085, 0.2300), (-0.0200, 0.2200), (-0.0400, 0.2145), (-0.0900, 0.2120)]
    face = np.interp(x, [-0.87, -0.6, 0.0, 0.70, 0.80, 0.905], [0.8775, 0.8760, 0.8705, 0.8640, 0.8655, 0.8740])
    ps = []
    for o, y in prof:
        up = np.clip((y - 0.230) / 0.055, 0, 1)
        # Where it turns up it follows the wheel opening's edge.
        ps.append(np.stack([x + 0.0 * up, y + rise * up, face + o * (1 - 0.35 * np.clip(rise / 0.11, 0, 1) * up)], -1))
    ps = np.array(ps)
    d1, d2 = np.gradient(ps, axis=1), np.gradient(ps, axis=0)
    n = unit(np.cross(d1, d2))
    n *= np.where(n[..., 2:].mean() < 0, -1, 1)
    m = rings(list(ps), list(n), False)
    for at, sg in ((0, -1), (-1, 1)):
        m = m + fan(ps[:, at], (sg, 0, 0))
    return m


BODY, LEFT, RIGHT = -1, 7, 8


def handle():
    """The painted flap in its rounded pocket, and the lock beside it."""
    e = lambda pts, r: rounded(on_side(pts), r, 8)
    out = []
    back = e([(-0.525, 0.759), (-0.525, 0.815), (-0.349, 0.815), (-0.349, 0.759)], [0.022, 0.010, 0.010, 0.022])
    dish = lambda x, v: side(x, v) - np.array([0, 0, 1.0]) * 0.021
    out.append(("paint", panel(dish, back, L(-0.02, 0.2, 6), L(-0.6, -0.3, 8), depth=0.001, hem=False)))
    flap = e([(-0.5185, 0.7775), (-0.5185, 0.8085), (-0.3555, 0.8085), (-0.3555, 0.7775)], [0.0125, 0.008, 0.008, 0.0125])
    lift = lambda x, v: side(x, v) + np.array([0, 0, 1.0]) * (0.001 + 0.004 * (1 - S.smooth((side(x, v)[..., 1:2] - 0.778) / 0.022)))
    out.append(("paint", panel(lift, flap, L(0.02, 0.12, 14), L(-0.53, -0.34, 18), depth=0.010, gap=0.001, radius=0.0035, step=0.006)))
    p = side(-0.568, side_v(-0.568, 0.792))
    n = unit([0, 0.12, 1])
    ring_ = lathe([(0.0125, -0.006), (0.0125, 0.0014), (0.0112, 0.0024), (0.0088, 0.0024), (0.0082, 0.0012), (0.0, 0.0012)], lambda r, a, h: np.stack([r * np.cos(a), r * np.sin(a), h], -1), 24)
    out.append(("black", ring_.move(p)))
    out.append(("steel", lathe([(0.0080, -0.002), (0.0080, 0.0018), (0.0, 0.0018)], lambda r, a, h: np.stack([r * np.cos(a), r * np.sin(a), h], -1), 20).move(p)))
    out.append(("void", box(p + [0, 0, 0.0019], (0.0008, 0.0040, 0.0004), 0.0002)))
    return out


def build():
    out = []
    for name, m in panels().items():
        for mat, q in [("paint", m)] + ([("void", m.skirt)] if getattr(m, "skirt", None) is not None else []):
            if name == "door":
                out += [(mat, RIGHT, q), (mat, LEFT, q.mirror())]
            elif name in ("wing", "scoop"):
                out.append((mat, BODY, q.both()))
            elif name == "vents":
                out.append((mat, BODY, q.both()))
            else:
                out.append((mat, BODY, q.mirror() if name == "quarter_left" else q))
    out.append(("paint", BODY, rocker().both()))
    # The quarter runs in under the roof's moulding at the back corner.
    x = L(-1.330, -1.612, arc_steps(12))
    a = np.stack([x, S.gap_y(x) - 0.001, S.gap_z(x) + 0.004], -1)
    b = np.stack([x, S.belt_y(x) - 0.026, S.belt_z(x) - 0.012], -1)
    rows_ = [a + (b - a) * k + [0, 0.004 * np.sin(np.pi * k), 0] for k in L(0, 1, 6)]
    out.append(("paint", BODY, rings(rows_, [np.tile(unit(np.array([-0.05, 1.0, 0.22])), (len(x), 1))] * 6, False).both()))
    out += [(mat, BODY, m) for mat, m in openings()]
    for mat, m in handle():
        out += [(mat, RIGHT, m), (mat, LEFT, m.mirror())]
    # Dark backs for the slots in the scoops and the bonnet.
    c = np.array(curve(SLOT, 10))
    z = S.side_z(c[:, 0], c[:, 1])
    line = np.stack([c[:, 0] - 0.004, c[:, 1] - 0.004, z - 0.040], -1)
    out.append(("void", BODY, sweep(line, [(-0.034, -0.030), (0.034, -0.030), (0.034, 0.002), (-0.034, 0.002)], shut=True, up=(0, 0, 1)).both()))
    vx, vz = VENT
    y = float(hood(*hood_uv(vx - 0.034, vz))[1])
    out.append(("void", BODY, box((vx - 0.034, y - 0.034, vz + 0.004), (0.050, 0.009, 0.016), 0.004).both()))
    return out

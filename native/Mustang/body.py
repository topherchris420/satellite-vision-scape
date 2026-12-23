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
HEADLAMP = S.HEADLAMP
TAIL_PANEL = [(0.4110, 0.7655), (0.4140, 0.8170), (0.4205, 0.8605), (0.4310, 0.8940), (0.4500, 0.9210), (0.4800, 0.9365), (0.5180, 0.9425), (0.5800, 0.9425), (0.6990, 0.9370), (0.7450, 0.9270), (0.8020, 0.9070), (0.8370, 0.8835), (0.8710, 0.8460), (0.9150, 0.7870), (0.9600, 0.7205)]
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
SCOOP = [(-0.8800, 0.6300), (-0.8797, 0.6375), (-0.8765, 0.6433), (-0.8700, 0.6465), (-0.8600, 0.6470), (-0.8350, 0.6463), (-0.8000, 0.6454), (-0.7650, 0.6445), (-0.7300, 0.6436), (-0.7050, 0.6430), (-0.6950, 0.6410), (-0.6880, 0.6365), (-0.6845, 0.6290), (-0.6820, 0.6150), (-0.6770, 0.5820), (-0.6715, 0.5450), (-0.6660, 0.5080), (-0.6605, 0.4700), (-0.6588, 0.4550), (-0.6605, 0.4450), (-0.6660, 0.4395), (-0.6760, 0.4382), (-0.6940, 0.4410), (-0.7150, 0.4478), (-0.7355, 0.4572), (-0.7570, 0.4700), (-0.7770, 0.4852), (-0.7980, 0.5055), (-0.8180, 0.5290), (-0.8360, 0.5535), (-0.8530, 0.5790), (-0.8680, 0.6045)]
SLOT = [(-0.8262, 0.6130), (-0.8175, 0.5880), (-0.7975, 0.5560), (-0.7710, 0.5235), (-0.7350, 0.4905)]


def pressed(x0, x1):
    """Rows of points that follow the line pressed into the side, as (x, v)."""
    x = np.arange(x0, x1, 0.022)
    v = side_v(x, S.line_y(x))
    # Set off square to the line, so the mesh between the rows is not skewed.
    m = np.gradient(v, x)
    c = 1 / np.sqrt(1 + m * m)
    n = np.stack([-m * c, c], -1)
    return [np.stack([x, v], -1) + n * ((side_v(x, S.line_y(x) + d) - v) * c)[:, None] for d in (-0.013, -0.0045, -0.0010, 0.0015, 0.0055, 0.014, 0.028)]


def by_the_line(q):
    """Whether (x, v) lies in the strip those rows cover."""
    h = side(q[:, 0], q[:, 1])[:, 1] - S.line_y(q[:, 0])
    return (h > -0.021) & (h < 0.040) & (q[:, 0] < 1.70)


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
    out["door"] = panel(side, o, rs, np.arange(-0.70, 0.80, 0.030), holes=[handle, lock], depth=0.020, skirt=True, open_=(1,), along=pressed(-0.70, 0.80), clear=by_the_line)

    # Front wing: door, cowl, bonnet gap, lamp, bumper seam, wheel, sill.
    lamp = curve(HEADLAMP, 200)
    u = np.array(lamp)
    outer = [q for q in lamp if q[0] > 0.655 and (q[1] > 0.64 or q[0] > 0.955)]
    line = on_side(face_xy(nose_m, outer[::2]))
    line = [q for q in line if q[0] < 2.088]
    arch = [(float(x), float(y)) for x, y in S.FRONT_ARCH(L(0, 1, arc_steps(60)))]
    arch = [q for q in arch if q[1] > SILL and not (q[0] > 1.3 and q[1] < 0.6035)]
    top = [(x, SHOULDER) for x in np.r_[np.arange(0.70, 2.07, 0.03), 2.094]]
    seam = on_side([(x, 0.6003 + 0.0022 * float(S.smooth((1.915 - x) / 0.25))) for x in L(1.915, 1.65, 26)])
    o = front[::-1] + top + line + seam + on_side(arch[::-1]) + on_side([(0.9045, SILL), (0.77, SILL)])
    cols = np.r_[np.arange(0.62, 0.90, 0.030), np.arange(0.90, 1.70, 0.022), np.arange(1.70, 2.12, 0.016)]
    out["wing"] = panel(side, o, rs, cols, depth=0.024, along=[np.array(on_side(ring(S.FRONT_ARCH, k, SILL))) for k in (0.004, 0.012, 0.022)] + pressed(0.62, 1.70), skirt=True, clear=by_the_line)

    # Quarter panel: door to tail lamp. The scoop is one piece let into it.
    edge = on_side(face_xy(tail_m, curve(TAIL_PANEL[JOINT:], 40)))
    arch = [(float(x), float(y)) for x, y in S.REAR_ARCH(L(0, 1, arc_steps(60)))]
    arch = [q for q in arch if q[1] > SILL and not (q[0] < -1.3 and q[1] < 0.6570)]
    seam = on_side(curve([(-1.861, 0.7170), (-1.838, 0.6950), (-1.800, 0.6745), (-1.740, 0.6635), (-1.65, 0.6590), (-1.505, 0.6570)], 24))
    o = rear + on_side([(-0.68, SILL), (-0.8746, SILL)]) + on_side(arch[::-1]) + seam[::-1] + edge[::-1] + [(x, SHOULDER) for x in np.r_[-2.0680, -2.0645, -2.0590, -2.0505, np.arange(-2.035, -0.64, 0.028)]]
    scoop = on_side(curve(SCOOP + SCOOP[:1], 110)[:-1])
    fuel = np.array(on_side([(-1.766 + 0.079 * np.cos(t), 0.781 + 0.079 * np.sin(t)) for t in L(0, 2 * np.pi, 64, False)]))
    cols = np.sort(np.r_[np.arange(-0.60, -0.90, -0.026), np.arange(-0.90, -1.66, -0.022), np.arange(-1.66, -2.09, -0.018)])
    lips = [np.array(on_side(ring(S.REAR_ARCH, k, SILL))) for k in (0.004, 0.012, 0.022)] + pressed(-2.05, -0.62)
    out["quarter"] = panel(side, o, rs, cols, holes=[scoop, fuel], depth=0.004, along=lips, skirt=True, clear=by_the_line)
    out["quarter_left"] = panel(side, o, rs, cols, holes=[scoop], depth=0.004, along=lips, skirt=True, clear=by_the_line)
    out["fuel"] = panel(side, fuel, rs, np.arange(-1.85, -1.68, 0.018), depth=0.012, skirt=True)

    def hollow(x, v):
        p = side(x, v)
        return p - np.stack([0 * x, 0 * x, scoop_depth(p[..., 0], p[..., 1])], -1)

    c = np.array(curve(SLOT, 30))
    d = np.gradient(c, axis=0)
    d /= np.linalg.norm(d, axis=1)[:, None]
    # The line the hollow is measured from lies along the slot's rear edge.
    wide = 0.0085 * np.sin(np.linspace(0.15, np.pi - 0.05, 30)) ** 0.6
    slot = np.r_[c + d[:, ::-1] * [1, -1] * 0.0006, (c - d[:, ::-1] * [1, -1] * wide[:, None])[::-1]]
    fine = 0.0065
    out["scoop"] = panel(hollow, scoop, np.arange(-0.36, -0.08, fine), np.arange(-0.90, -0.64, fine), holes=[on_side(slot)], depth=0.012, gap=0.0026, radius=0.0020, step=0.006, skirt=True)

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
    b = panel(fn, o, ts, ss, out=-1, scale=(1.5, 0.62), holes=[vent, vent * [1, -1]], depth=0.018, radius=0.0030, gap=0.0030, skirt=True)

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
    v = panel(bulge, vent, grid_t, grid_s, out=-1, scale=(1.5, 0.62), holes=[hole], depth=0.010, gap=0.0010, radius=0.0010, step=0.006, skirt=True)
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
    return curve(pts, 50) + [(0.4115, 0.7450), (0.4115, 0.7168)]


def bootlid():
    ed = lid_edge()

    def uv(z, y):
        t = z / 0.70
        for _ in range(6):
            s = deck_s(y=y, t=t)
            t = z / float(S.deck_edge(s)[2])
        return s, t

    rear = [uv(z, y) for z, y in ed]
    bottom = [uv(z, y) for z, y in ((0.30, 0.7165), (0.208, 0.7165), (0.196, 0.7120), (0.184, 0.7045), (0.0, 0.7040))]
    top = [(deck_s(x=-1.655 + 0.068 * float(S.smooth((t - 0.30) / 0.45)), t=t), t) for t in L(0, 0.994, 18)]
    sides = [(deck_s(x=x, t=1.0), 1.0) for x in np.r_[np.arange(-1.68, -2.02, -0.03), -2.045]] + [(deck_s(y=y, t=0.995), 0.995) for y in (0.985, 0.968, 0.952, 0.943)]
    half = top + sides + rear + bottom
    o = half + [(s, -t) for s, t in half[::-1][1:-1]]
    zs = lambda z: z / 0.695
    stop = rounded([uv(z, y) for z, y in ((-0.131, CHMSL - 0.0105), (-0.118, CHMSL + 0.0115), (0.118, CHMSL + 0.0115), (0.131, CHMSL - 0.0105))], [0.006, 0.020, 0.020, 0.006])
    sc = (float(np.linalg.norm(np.diff(deck(L(0, 1, 400), 0.0), axis=0), axis=1).sum()), 0.70)
    # The licence plate's own panel, across the middle of the lid.
    app = [(0.0, 0.9200), (0.150, 0.9190), (0.262, 0.9150), (0.300, 0.9070), (0.3240, 0.8880), (0.3335, 0.8550), (0.3355, 0.8200), (0.3340, 0.7700), (0.3310, 0.7165)]
    app = curve(app, 40)
    ah = [uv(z, y) for z, y in app] + bottom[1:]
    plate = np.array(ah + [(s, -t) for s, t in ah[::-1][1:-1]])
    ts = np.unique(np.r_[L(-0.985, 0.985, 57)])
    ss = np.r_[L(0.05, 0.62, 24), L(0.635, 0.998, 40)]
    fn = lambda s, t: deck(s, t)
    # The lid comes away round the panel: cut it out of the outline from below.
    cut = half[: len(top) + len(sides) + len(rear)] + [uv(0.3315, 0.7165)] + [uv(z, y) for z, y in app[::-1]][1:]
    lid = cut + [(s, -t) for s, t in cut[::-1][1:-1]]
    a = panel(fn, lid, ts, ss, out=1, holes=[stop], scale=sc, depth=0.018, radius=0.0034, skirt=True)
    # In it, a hollow with sloping ends and a sharp brow over the plate. The panel runs down into it,
    # and is slit along the brow, where it would have to jump.
    h = PLATE["top"]
    sag = lambda z: 0.036 * S.smooth((0.291 - np.abs(z)) / 0.112)

    def sunk(s, t):
        q = deck(s, t)
        return q + np.stack([sag(q[..., 2]) * (1 - S.smooth((q[..., 1] - h + 0.0045) / 0.0015)), 0 * q[..., 0], 0 * q[..., 0]], -1)

    slit = [uv(z, h - 0.0035 + up) for z, up in [(z, 0.0002) for z in L(-0.270, 0.270, 24)] + [(z, -0.0002) for z in L(0.270, -0.270, 24)]]
    fine = np.r_[L(0.165, 0.300, 18), L(0.183, 0.205, 6)] / 0.70
    b = panel(sunk, plate, np.unique(np.r_[ts, fine, -fine]), ss, out=1, holes=[slit], scale=sc, depth=0.010, gap=0.0036, radius=0.0026, skirt=True)
    zz = np.r_[L(0, 0.170, 8), L(0.176, 0.286, 14)]
    dip, w = sag(zz), len(zz)
    # What shows of the panel's back through the slit.
    rows_ = [np.stack([[deck(*uv(z, y))[0] for z in zz] + dip + 0.0035, np.full(w, y), zz], -1) for y in (h - 0.022, h - 0.010, h + 0.003)]
    floor = rings(rows_, [np.tile([-1.0, 0, 0], (w, 1))] * 3, False).both()
    # The brow's underside, from the lip back to the floor.
    e0 = np.array([deck(*uv(z, h + 0.002)) for z in zz])
    e1 = np.stack([e0[:, 0] + dip + 0.004, np.full(w, h + 0.002), zz], -1)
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
MOUTH = [(0.0, 0.5660), (0.050, 0.5670), (0.106, 0.5690), (0.148, 0.5725), (0.190, 0.5800), (0.221, 0.5915), (0.2487, 0.6105), (0.2716, 0.6325), (0.2880, 0.6580), (0.2975, 0.6835)]
GRILLE = [(0.0, 0.6190), (0.050, 0.6195), (0.100, 0.6210), (0.143, 0.6240), (0.178, 0.6310), (0.206, 0.6405), (0.231, 0.6530), (0.251, 0.6660), (0.268, 0.6760), (0.2790, 0.6835)]
INTAKE = [(0.0, 0.3790), (0.160, 0.3790), (0.300, 0.3795), (0.3980, 0.3800), (0.4100, 0.3740), (0.4040, 0.3570), (0.3820, 0.3370), (0.3480, 0.3170), (0.3070, 0.3060), (0.2500, 0.3010), (0.1400, 0.2975), (0.0, 0.2960)]
FOG = [(0.4640, 0.3800), (0.5700, 0.3805), (0.6550, 0.3810), (0.6780, 0.3780), (0.6810, 0.3640), (0.6640, 0.3460), (0.6350, 0.3320), (0.5950, 0.3240), (0.5400, 0.3270), (0.4850, 0.3350), (0.4580, 0.3450), (0.4480, 0.3600), (0.4500, 0.3750)]
#: The mouth of the lamp pocket, at the outer end of that hollow.
POCKET = [(0.5230, 0.3785), (0.5800, 0.3790), (0.6440, 0.3795), (0.6680, 0.3770), (0.6710, 0.3660), (0.6570, 0.3530), (0.6310, 0.3440), (0.5950, 0.3400), (0.5560, 0.3420), (0.5290, 0.3490), (0.5170, 0.3570), (0.5140, 0.3650), (0.5160, 0.3740)]


def on_cover(front, pts):
    q = [S.bumper_uv(front, z, y) for z, y in pts]
    return [(0.0 if z == 0 else u, v) for (u, v), (z, _) in zip(q, pts)]


def level_rows(front, us, height, off):
    """Lines of points along a cover, `off` metres below a line whose height is given for each u."""
    v = L(0, 1, 400)
    y = S.bumper(front)(np.abs(us)[:, None], v[None, :])[..., 1]
    return [np.array([(u, float(np.interp(h - at, -y[i], v))) for i, (u, at) in enumerate(zip(us, np.broadcast_to(height, us.shape)))]) for h in off]


def front_cover():
    end = float(np.interp(-1.60, -S.front_plan(L(0, 1, 2000))[:, 0], L(0, 1, 2000)))
    vy = lambda u, y: float(np.interp(-y, -S.bumper(True)(np.full(400, u), L(0, 1, 400))[:, 1], L(0, 1, 400)))
    # Top edge: the mouth, up between grille and lamp, along under the lamp, back along the wing.
    lamp = [q for q in curve(HEADLAMP, 300)]
    # Down round its inner corner, then outwards along its foot.
    k = next(i for i, q in enumerate(lamp) if q[0] > 0.405)
    e = next(i for i, q in enumerate(lamp) if q[0] > 0.90 and q[1] < 0.5935)
    ring_ = lamp[k::-1] + lamp[: e - 1 : -1]
    pts = nose_m(np.array([q[0] for q in ring_]), np.array([q[1] for q in ring_]))
    up = on_cover(True, [(0.2975, 0.6835), (0.330, 0.6845), (0.372, 0.6835)] + [(float(p[2]), float(p[1])) for p in pts[::2]])
    # Behind the lamp the seam runs level to the wheel.
    u1 = up[-1][0]
    back = [(u, vy(u, 0.5982 + 0.0022 * S.smooth((u - u1) / 0.12))) for u in L(u1 + 0.006, end, 26)]
    arch = [(float(x), float(y)) for x, y in S.FRONT_ARCH(L(0.5, 1, arc_steps(60))) if y < 0.600]
    ux = lambda x: float(np.interp(-x, -S.front_plan(L(0, 1, 2000))[:, 0], L(0, 1, 2000)))
    side_ = [(ux(x), vy(ux(x), y)) for x, y in arch if y > 0.262]
    bottom = [(u, 0.985) for u in L(ux(1.71), 0, 30)]
    half = on_cover(True, MOUTH) + up[1:] + back + side_ + bottom
    fog = on_cover(True, curve(FOG + FOG[:1], 50)[:-1])
    intake = on_cover(True, INTAKE)
    holes = [both_ways(intake), fog, [(-u, v) for u, v in fog]]
    us = np.r_[L(0, 0.30, 12), L(0.32, 0.75, 34), L(0.77, 0.99, 14)]
    # Finer where the plate pad's sides stand up.
    pad = float(np.interp(0.1365, S.front_plan(L(0, 1, 900))[:, 1], L(0, 1, 900)))
    us = np.r_[[u for u in us if abs(u - pad) > 0.008], pad + np.array([-0.0050, -0.0020, 0.0, 0.0020, 0.0050])]
    us = np.unique(np.r_[-us, us])
    vs = np.r_[L(0.02, 0.30, 14), L(0.31, 0.46, 18), L(0.47, 0.99, 34)]
    # Rows that follow the ledge.
    line = level_rows(True, us, S.ledge_y(np.minimum(np.abs(us), 0.93)), (0.030, 0.016, 0.0080, 0.0025, 0.0008, -0.0008, -0.0026, -0.0070, -0.0130, -0.0240))
    fn = S.bumper(True)

    def clear(q):
        h = S.ledge_y(np.minimum(np.abs(q[:, 0]), 0.93)) - fn(q[:, 0], q[:, 1])[:, 1]
        return (h > -0.040) & (h < 0.032)

    return cover(True, both_ways(half), holes, vs, us, along=line, clear=clear, depth=0.014, gap=0.0002, radius=0.0050, step=0.011, skirt=True, bare=lambda p: ((p[:, 1] < 0.3815) & (p[:, 0] > 2.0)) | ((np.abs(p[:, 2]) < 0.294) & (p[:, 1] > 0.5)) | ((np.abs(p[:, 2]) < 0.42) & (p[:, 1] > 0.670)))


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
    # The intake's floor climbs to a narrow slit under the bumper, split by one post that flares at both ends.
    paint += roll(True, INTAKE[4:], [(0.3150, 0.3770), (0.3080, 0.3750), (0.2950, 0.3725), (0.2750, 0.3710), (0.2450, 0.3700), (0.2000, 0.3692), (0.1000, 0.3685), (0.0, 0.3680)], 0.085).both()
    x = float(S.bumper(True)(*S.bumper_uv(True, 0, 0.379))[0])
    post = []
    for y, w in ((0.3300, 0.0120), (0.3400, 0.0072), (0.3500, 0.0055), (0.3600, 0.0055), (0.3700, 0.0070), (0.3790, 0.0120), (0.3850, 0.0200)):
        o = rounded([(-0.026, -w), (0.026, -w * 0.75), (0.026, w * 0.75), (-0.026, w)], min(w * 0.7, 0.006), 3)
        lean = 0.030 * (y - 0.330) / 0.05
        post.append(np.stack([x - 0.060 + lean + o[:, 0], np.full(len(o), y), o[:, 1]], -1))
    post = np.array(post)
    c = post.mean(1, keepdims=True)
    paint += rings(list(post), list(unit((post - c) * [1, 0, 3.0])))
    void = box((x - 0.170, 0.366, 0), (0.070, 0.045, 0.40), 0.004)
    # The hollow beside it runs out to a pocket with a lamp in it.
    paint += roll(True, FOG[3:] + FOG[:1], POCKET[3:] + POCKET[:1], 0.030).both()
    black, glass, silver = Mesh(), Mesh(), Mesh()
    mouth = np.array(curve(POCKET + POCKET[:1], arc_steps(50))[:-1])
    p = np.array([S.bumper(True)(*S.bumper_uv(True, z, 0.379)) for z in mouth[:, 0]])
    p = np.stack([p[:, 0] - 0.031, mouth[:, 1], mouth[:, 0]], -1)
    back = p - [0.050, 0, 0]
    mid = p.mean(0)
    black += rings([p, back], [unit((mid - p) * [0, 1, 1])] * 2)
    face = lambda k, d: mid + (p - mid) * [1.0, k, k] - [d, 0, 0]
    lens = [face(k, d) for k, d in ((0.02, 0.0165), (0.4, 0.0170), (0.75, 0.0185), (0.985, 0.0220))]
    glass += rings(lens, [np.tile(unit([1.0, 0, 0.15]), (len(p), 1))] * 4)
    silver += rings([q - [0.004 + 0.020 * (1 - k * k), 0, 0] for q, k in zip(lens, (0.02, 0.4, 0.75, 0.985))], [unit(np.array([1.0, 0, 0]) + (mid - p) * 6 * k) for k in (0.02, 0.4, 0.75, 0.985)])
    void += box((float(back[:, 0].min()) - 0.004, 0.360, float(mid[2])), (0.010, 0.040, 0.075), 0.004).both()
    out = [("lens_smoke", glass.both()), ("reflector", silver.both())]
    return [("paint", paint), ("black", black.both()), ("void", void)] + out


VALANCE = 0.4060


def rear_cover():
    lengths = L(0, 1, 2000)
    px = S.rear_plan(lengths)
    ux = lambda x: float(np.interp(x, px[:, 0], lengths))
    fn = S.bumper(False)
    vy = lambda u, y: float(np.interp(-y, -fn(np.full(400, u), L(0, 1, 400))[:, 1], L(0, 1, 400)))
    lift = float(fn(ux(-2.15), 0.012)[1])
    top = [(u, 0.012) for u in L(0, ux(-2.16), 20)] + [(u, vy(u, float(np.interp(-u, [-ux(-1.905), -ux(-2.13)], [0.7185, lift - 0.0004])))) for u in L(ux(-2.13), ux(-1.905), 10)]
    seam = curve([(-1.880, 0.7100), (-1.838, 0.6935), (-1.800, 0.6750), (-1.740, 0.6640), (-1.65, 0.6595), (-1.530, 0.6575)], 22)
    arch = [(float(x), float(y)) for x, y in S.REAR_ARCH(L(0, 0.5, arc_steps(60))) if y < 0.650][::-1]
    behind = [(ux(x), vy(ux(x), y)) for x, y in seam + arch if y > 0.318]
    foot = [(u, 0.965) for u in L(ux(-1.67), ux(-2.05), 12)]
    # The lower insert between the tailpipes.
    low = curve([(0.0, VALANCE), (0.30, VALANCE - 0.001), (0.52, VALANCE - 0.004), (0.590, VALANCE - 0.010), (0.632, 0.3780), (0.6600, 0.3460), (0.6700, 0.3330)], 30)
    lowuv = [S.bumper_uv(False, z, y) for z, y in low] + [(ux(-2.17), 0.985)]
    half = top + behind + foot + lowuv[::-1]
    us = np.r_[L(0, 0.30, 14), L(0.32, 0.66, 32), L(0.68, 0.99, 18)]
    # Finer where the top edge dips under the number plate.
    dip = [float(np.interp(z, S.rear_plan(L(0, 1, 900))[:, 1], L(0, 1, 900))) for z in (0.186, 0.190, 0.194, 0.198, 0.203)]
    us = np.r_[[u for u in us if min(abs(u - d) for d in dip) > 0.006], dip]
    us = np.unique(np.r_[-us, us])
    vs = np.r_[L(0.01, 0.40, 26), L(0.415, 0.99, 34)]
    line = level_rows(False, us, S.REAR_CREASE, (0.020, 0.0100, 0.0040, 0.0011, 0.0, -0.0011, -0.0045, -0.0100, -0.0140, -0.0175, -0.0205))
    rise = lambda q: S.REAR_CREASE - fn(q[:, 0], q[:, 1])[:, 1]
    clear = lambda q: (rise(q) < 0.026) & (rise(q) > -0.024)
    m = cover(False, both_ways(half), [], vs, us, along=line, clear=clear, depth=0.014, gap=0.0036, radius=0.0030, step=0.011, skirt=True)
    under = lowuv + [(u, 0.99) for u in L(ux(-2.17), 0, 14)][1:]
    v = cover(False, both_ways(under), [], vs, us, depth=0.012, gap=0.0040, radius=0.0030, step=0.012, skirt=True)
    return m, v


def rocker():
    """The moulded skirt under the door. It ends flush with the wheels' openings."""
    x = np.r_[-0.872, -0.8705, -0.867, -0.861, -0.851, -0.825, -0.790, L(-0.75, 0.80, arc_steps(18)), L(0.835, 0.878, arc_steps(4)), 0.890, 0.897, 0.9015, 0.9035]
    prof = [(-0.060, 0.2915), (-0.0400, 0.2912), (-0.0200, 0.2900), (-0.0080, 0.2850), (-0.0015, 0.2740), (0.0, 0.2600), (-0.0015, 0.2460), (-0.0070, 0.2320), (-0.0180, 0.2215), (-0.0380, 0.2150), (-0.0900, 0.2120)]
    face = np.interp(x, [-0.87, -0.6, 0.0, 0.70, 0.80, 0.905], [0.8775, 0.8760, 0.8705, 0.8640, 0.8630, 0.8640])
    # The end is turned round a small radius, and its foot is swept back.
    turn_ = np.clip(np.maximum((x - 0.8875) / 0.016, (-0.856 - x) / 0.016), 0, 1)
    face = face - 0.013 * (1 - np.sqrt(1 - turn_**2))
    last = S.smooth((x - 0.70) / 0.20) - S.smooth((-0.70 - x) / 0.15)
    ps = []
    for o, y in prof:
        back = 0.0045 + 0.030 * np.clip((0.262 - y) / 0.050, 0, 1) ** 2
        ps.append(np.stack([x - back * last, np.full_like(x, y), face + o], -1))
    ps = np.array(ps)
    d1, d2 = np.gradient(ps, axis=1), np.gradient(ps, axis=0)
    n = unit(np.cross(d1, d2))
    n *= np.where(n[..., 2:].mean() < 0, -1, 1)
    m = rings(list(ps), list(n), False)
    for at, sg in ((0, -1), (-1, 1)):
        # A flat end, from the outside in to the floor.
        e = ps[:, at]
        m = m + rings([e, np.c_[e[:, 0], np.clip(e[:, 1], 0.222, 0.289), np.full(len(e), 0.770)]], [np.tile([sg, 0, 0.0], (len(e), 1))] * 2, False).both()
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

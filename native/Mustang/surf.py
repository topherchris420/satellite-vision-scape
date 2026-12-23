"""
The outer skin of a 1994-95 Mustang convertible as smooth functions.

Car space, as the game uses it: x forward, y up, z to the right, origin on the
ground between the axles, metres. Every number was measured off photographs whose
cameras were solved together from the published wheelbase; the residuals were one
or two pixels, a few millimetres on the car.
"""
import numpy as np


def spline(pts):
    """Natural cubic through the points, straight beyond the ends."""
    x, y = np.array(sorted(pts), float).T
    n = len(x)
    h = np.diff(x)
    a = np.zeros((n, n))
    b = np.zeros(n)
    a[0, 0] = a[-1, -1] = 1
    for i in range(1, n - 1):
        a[i, i - 1 : i + 2] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        b[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1])
    m = np.linalg.solve(a, b)
    s0 = (y[1] - y[0]) / h[0] - h[0] * (2 * m[0] + m[1]) / 6
    s1 = (y[-1] - y[-2]) / h[-1] + h[-1] * (2 * m[-1] + m[-2]) / 6

    def f(q):
        q = np.asarray(q, float)
        i = np.clip(np.searchsorted(x, q) - 1, 0, n - 2)
        d, t = h[i], q - x[i]
        u = d - t
        v = (m[i] * u**3 + m[i + 1] * t**3) / (6 * d) + (y[i] / d - m[i] * d / 6) * u + (y[i + 1] / d - m[i + 1] * d / 6) * t
        return np.where(q < x[0], y[0] + s0 * (q - x[0]), np.where(q > x[-1], y[-1] + s1 * (q - x[-1]), v))

    return f


def path(pts):
    """A smooth curve through points, by distance along it from 0 to 1."""
    p = np.array(pts, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    fs = [spline(list(zip(d / d[-1], p[:, k]))) for k in range(p.shape[1])]
    g = lambda t: np.stack([f(t) for f in fs], -1)
    g.length = d[-1]
    return g


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


lerp = lambda a, b, t: a + (b - a) * t


def unit2(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


class Table:
    """A smooth function of x and a second measure, given as rows of splines in x."""

    def __init__(self, rows):
        self.k = np.array([r[0] for r in rows], float)
        self.f = [spline(r[1]) for r in rows]
        n = len(self.k)
        # Interpolation between the rows is linear in their values, so it can be tabulated.
        self.basis = [spline([(k, float(i == j)) for j, k in enumerate(self.k)]) for i in range(n)]

    def __call__(self, x, y):
        y = np.clip(y, self.k[0], self.k[-1])
        return sum(b(y) * f(x) for b, f in zip(self.basis, self.f))


# -- Side ---------------------------------------------------------------------
#: Half the car's width at its widest, just under the door handles.
width = spline([(-2.10, 0.7444), (-2.0, 0.7904), (-1.93, 0.8128), (-1.861, 0.8344), (-1.764, 0.8608), (-1.6, 0.891), (-1.45, 0.907), (-1.26, 0.913), (-1.05, 0.913), (-0.87, 0.910), (-0.65, 0.900), (-0.3, 0.892), (0.2, 0.884), (0.69, 0.879), (1.0, 0.881), (1.31, 0.886), (1.5, 0.886), (1.65, 0.881), (1.8, 0.858), (1.9, 0.830), (1.98, 0.803), (2.06, 0.768), (2.12, 0.735)])
#: How far the side stands in from that at each height: a crease level with the top of the
#: scoop, a hollow under it, a swell above the sill.
_in = Table([
    (0.200, [(-2.2, 0.050), (-1.6, 0.050), (-0.87, 0.085), (0.0, 0.100), (0.69, 0.105), (1.6, 0.060), (2.2, 0.060)]),
    (0.290, [(-2.2, 0.026), (-1.6, 0.026), (-0.87, 0.052), (-0.6, 0.056), (0.0, 0.056), (0.69, 0.056), (0.95, 0.040), (1.6, 0.014), (2.2, 0.014)]),
    (0.330, [(-2.2, 0.020), (-1.6, 0.020), (-0.87, 0.034), (-0.6, 0.036), (0.0, 0.034), (0.69, 0.031), (0.95, 0.022), (1.6, 0.009), (2.2, 0.009)]),
    (0.380, [(-2.2, 0.017), (-1.6, 0.017), (-0.87, 0.019), (-0.6, 0.0205), (0.0, 0.0195), (0.69, 0.0185), (0.95, 0.012), (1.6, 0.006), (2.2, 0.006)]),
    (0.430, [(-2.2, 0.016), (-1.6, 0.016), (-0.87, 0.015), (-0.6, 0.0165), (0.0, 0.0175), (0.69, 0.0185), (0.95, 0.011), (1.6, 0.005), (2.2, 0.005)]),
    (0.490, [(-2.2, 0.012), (-1.6, 0.012), (-0.87, 0.018), (-0.6, 0.0225), (0.0, 0.0215), (0.69, 0.0185), (0.95, 0.011), (1.6, 0.003), (2.2, 0.003)]),
    (0.550, [(-2.2, 0.006), (-1.6, 0.006), (-0.87, 0.018), (-0.6, 0.0245), (0.0, 0.0215), (0.69, 0.0145), (0.95, 0.009), (1.6, 0.001), (2.2, 0.001)]),
    (0.595, [(-2.2, 0.001), (-1.6, 0.001), (-0.87, 0.0150), (-0.6, 0.0220), (0.0, 0.0180), (0.69, 0.0110), (0.95, 0.007), (1.6, 0.000), (2.2, 0.000)]),
    (0.618, [(-2.2, 0.000), (-1.6, 0.000), (-0.87, 0.0105), (-0.6, 0.0175), (0.0, 0.0140), (0.69, 0.0085), (0.95, 0.0055), (1.6, 0.000), (2.2, 0.000)]),
    (0.632, [(-2.2, 0.000), (-1.6, 0.000), (-0.87, 0.0060), (-0.6, 0.0100), (0.0, 0.0085), (0.69, 0.0055), (0.95, 0.0035), (1.6, 0.000), (2.2, 0.000)]),
    (0.645, [(-2.2, 0.000), (-1.6, 0.000), (-0.87, 0.0040), (-0.6, 0.0072), (0.0, 0.0062), (0.69, 0.0040), (0.95, 0.0025), (1.6, 0.000), (2.2, 0.000)]),
    (0.690, [(-2.2, 0.000), (-1.6, 0.000), (-0.87, 0.0010), (-0.6, 0.0020), (0.0, 0.0018), (0.69, 0.0010), (0.95, 0.0005), (1.6, 0.001), (2.2, 0.001)]),
    (0.740, [(-2.2, 0.000), (2.2, 0.000)]),
    (0.800, [(-2.2, 0.000), (2.2, 0.000)]),
])

#: Where the shoulder starts to curl over.
shoulder_y = spline([(-2.2, 0.7344), (-2.0, 0.7618), (-1.85, 0.7798), (-1.7, 0.768), (-1.3, 0.765), (-0.9, 0.745), (-0.63, 0.725), (0.0, 0.715), (0.67, 0.705), (0.9, 0.735), (1.1, 0.790), (1.31, 0.770), (1.5, 0.6787), (1.7, 0.6166), (1.85, 0.5746), (1.95, 0.5834), (2.05, 0.5962), (2.15, 0.5715)])
#: How early it leans in: the front wings roll over sooner than the doors do.
_roll = spline([(-2.2, 0.165), (-2.0, 0.297), (-1.75, -0.121), (-1.5, 0), (-0.5, 0), (0.0, 0), (0.8, 0), (0.95, 0.02), (1.1, 0.08), (1.4, -0.256), (1.7, 0.703), (1.85, 0.570), (2.0, -0.211), (2.1, -0.114), (2.25, -0.114)])
#: The upper edge of the side: bonnet gap, belt, boot-lid gap.
gap_y = spline([(-2.081, 0.930), (-2.0725, 0.943), (-2.0645, 0.958), (-2.0535, 0.976), (-2.0365, 0.993), (-2.00, 1.006), (-1.92, 1.019), (-1.80, 1.030), (-1.68, 1.035), (-1.60, 1.032), (-1.50, 1.024), (-1.37, 1.0125), (-1.14, 0.994), (-0.90, 0.972), (-0.63, 0.951), (-0.30, 0.9275), (0.0, 0.9115), (0.30, 0.900), (0.52, 0.8955), (0.665, 0.896), (0.735, 0.906), (0.80, 0.915), (0.875, 0.923), (0.975, 0.9265), (1.113, 0.913), (1.249, 0.896), (1.377, 0.878), (1.497, 0.862), (1.611, 0.847), (1.722, 0.831), (1.824, 0.813), (1.891, 0.795), (1.953, 0.775), (2.010, 0.754), (2.060, 0.733), (2.100, 0.712), (2.14, 0.690)])
gap_z = spline([(-2.12, 0.700), (-2.04, 0.702), (-1.90, 0.702), (-1.75, 0.703), (-1.62, 0.706), (-1.53, 0.712), (-1.457, 0.731), (-1.37, 0.757), (-1.26, 0.781), (-1.14, 0.795), (-0.90, 0.8035), (-0.63, 0.806), (-0.30, 0.806), (0.0, 0.805), (0.35, 0.804), (0.665, 0.802), (0.735, 0.782), (0.80, 0.748), (0.875, 0.690), (0.975, 0.626), (1.113, 0.617), (1.40, 0.617), (1.70, 0.617), (2.10, 0.620), (2.2, 0.620)])
#: Its slope where it arrives there, in degrees from the horizontal.
_tilt = spline([(-2.2, 80), (-2.08, 74), (-2.0, 43.4), (-1.88, 25), (-1.75, 22), (-1.65, 22), (-1.50, 26), (-1.30, 40), (-0.63, 47), (0.65, 45), (0.74, 27), (0.90, 14), (1.1, 15), (1.6, 14.4), (1.9, 3.8), (2.1, 21.1)])
SHOULDER = 0.24


def side_z(x, y):
    """How far out the side stands, below the shoulder."""
    return width(x) - _in(x, y)


def _section(x, v):
    x = np.asarray(x, float)
    ys = shoulder_y(x)
    y = ys + np.minimum(v, 0)
    low = np.stack([x, y, side_z(x, y)], -1)
    # A cubic from the flank, upright, to the gap at its own slope.
    w = np.clip(v / SHOULDER, 0, 1.15)[..., None]
    k0 = np.stack([x, ys, side_z(x, ys)], -1)
    g = np.stack([x, gap_y(x), gap_z(x)], -1)
    rise, run = g[..., 1] - ys, k0[..., 2] - g[..., 2]
    a = np.radians(_tilt(x))
    size = np.hypot(rise, run)
    lean = _roll(x)
    k1 = k0 + np.stack([0 * x, (0.56 - 0.1 * lean) * rise, 0.004 - 0.30 * lean * run], -1)
    d = 0.36 * size
    k2 = g + np.stack([0 * x, -np.sin(a) * d, np.cos(a) * d], -1)
    over = (1 - w) ** 3 * k0 + 3 * w * (1 - w) ** 2 * k1 + 3 * w * w * (1 - w) * k2 + w**3 * g
    return np.where((v > 0)[..., None], over, low)


#: The line pressed into the side from the tail lamp to the front wheel, just under the belt. Four
#: photographs, unrolled on to this surface, put it at the same heights to within a few millimetres.
line_y = spline([(-2.05, 0.959), (-1.90, 0.955), (-1.60, 0.946), (-1.20, 0.9245), (-0.65, 0.8925), (0.0, 0.8640), (0.40, 0.8440), (0.70, 0.8285), (0.90, 0.8185), (1.20, 0.8030), (1.45, 0.7800), (1.60, 0.7610), (1.80, 0.7300)])


def _pressed(x, y):
    """How far the shoulder stands out over that line."""
    h = y - line_y(x)
    ends = smooth((x + 2.03) / 0.22) * smooth((1.68 - x) / 0.42)
    return 0.0032 * ends * smooth((h + 0.0035) / 0.0075) * np.exp(-np.maximum(h, 0) / 0.034)


def side(x, v, s=1):
    """Point on the body side. v runs up: metres below the shoulder (-), then 0 to SHOULDER over it."""
    x, v = np.broadcast_arrays(np.asarray(x, float), np.asarray(v, float))
    p = _section(x, v)
    out = _pressed(x, p[..., 1])
    return (p + np.stack([0 * x, 0.35 * out, out], -1)) * np.array([1, 1, s])


def side_v(x, y):
    """v for a height on the side."""
    x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float))
    out = np.empty(x.shape)
    t = np.linspace(0, SHOULDER * 1.1, 90)
    for i in np.ndindex(x.shape):
        base = float(shoulder_y(x[i]))
        out[i] = y[i] - base if y[i] <= base else np.interp(y[i], side(np.full(90, x[i]), t)[:, 1], t)
    return out if out.shape else float(out)


# -- Wheel openings: outlines on the side, from the rear foot over the top to the front foot ------
FRONT_ARCH = path([(0.905, 0.290), (0.910, 0.360), (0.924, 0.445), (0.956, 0.525), (1.000, 0.585), (1.055, 0.636), (1.117, 0.679), (1.180, 0.706), (1.249, 0.7225), (1.313, 0.7245), (1.381, 0.714), (1.454, 0.690), (1.524, 0.653), (1.587, 0.604), (1.633, 0.547), (1.662, 0.481), (1.680, 0.406), (1.690, 0.335), (1.692, 0.262)])
REAR_ARCH = path([(-1.655, 0.300), (-1.646, 0.370), (-1.631, 0.435), (-1.605, 0.502), (-1.566, 0.571), (-1.515, 0.630), (-1.452, 0.672), (-1.385, 0.700), (-1.320, 0.7145), (-1.258, 0.7185), (-1.195, 0.7145), (-1.130, 0.697), (-1.062, 0.662), (-1.002, 0.609), (-0.950, 0.543), (-0.913, 0.470), (-0.892, 0.395), (-0.878, 0.320), (-0.872, 0.262)])


# -- Bonnet ---------------------------------------------------------------------
hood_mid = path([(0.86, 0.968), (1.00, 0.9725), (1.137, 0.970), (1.24, 0.963), (1.338, 0.951), (1.434, 0.938), (1.525, 0.9235), (1.614, 0.908), (1.70, 0.891), (1.80, 0.867), (1.90, 0.838), (2.00, 0.803), (2.08, 0.769), (2.145, 0.735), (2.190, 0.707), (2.217, 0.684), (2.232, 0.655)])
_ex = [0.86, 1.00, 1.113, 1.249, 1.338, 1.42, 1.50, 1.585, 1.67, 1.76, 1.85, 1.935, 2.00, 2.052, 2.090, 2.115, 2.128]
hood_edge = path([(x, float(gap_y(x)) if x < 2.1 else y, float(gap_z(x)) if x > 0.95 else 0.628) for x, y in zip(_ex, [0] * 15 + [0.696, 0.668])])
#: The edge of the raised middle, from the cowl to the lamps.
ridge_z = spline([(0.85, 0.548), (1.03, 0.525), (1.24, 0.497), (1.434, 0.471), (1.70, 0.436), (1.95, 0.398), (2.12, 0.360), (2.25, 0.33)])


def hood(s, t, sg=1):
    """s from the cowl (0) to the nose (1), t from the centre line (0) to the gap (1)."""
    s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float))
    m, e = hood_mid(s), hood_edge(s)
    a = np.abs(t)
    x = e[..., 0] + (m[..., 0] - e[..., 0]) * (1 - a**2.0)
    z = t * e[..., 2]
    # Gently crowned across the middle, then down a soft step to the wings.
    r = ridge_z(x) / e[..., 2]
    drop = m[..., 1] - e[..., 1]
    f = 0.40 * (a / r) ** 2
    out = np.clip((a - r) / (1 - r), 0, 1.2)
    f = np.where(a < r, f, 0.40 + 0.60 * (1 - (1 - np.minimum(out, 1)) ** 1.55) + 0.2 * np.maximum(out - 1, 0))
    y = m[..., 1] - drop * f
    return np.stack([x, y, sg * z], -1)


# -- Boot lid -------------------------------------------------------------------
deck_mid = path([(-1.58, 1.066), (-1.70, 1.0645), (-1.80, 1.060), (-1.90, 1.052), (-2.00, 1.0405), (-2.06, 1.0305), (-2.098, 1.0195), (-2.122, 1.004), (-2.138, 0.982), (-2.149, 0.952), (-2.156, 0.915), (-2.160, 0.860), (-2.162, 0.800), (-2.160, 0.728)])
deck_edge = path([(-1.58, 1.031, 0.707), (-1.70, 1.0345, 0.703), (-1.80, 1.030, 0.703), (-1.90, 1.0215, 0.702), (-1.985, 1.009, 0.702), (-2.027, 0.998, 0.702), (-2.048, 0.985, 0.7025), (-2.0605, 0.968, 0.702), (-2.0675, 0.945, 0.701), (-2.0690, 0.915, 0.700), (-2.0685, 0.880, 0.699), (-2.0670, 0.830, 0.697), (-2.0645, 0.780, 0.695), (-2.0610, 0.716, 0.692)])


def deck(s, t, sg=1):
    s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float))
    m, e = deck_mid(s), deck_edge(s)
    f = 1 - np.abs(t) ** 2.2
    return np.stack([e[..., 0] + (m[..., 0] - e[..., 0]) * f, e[..., 1] + (m[..., 1] - e[..., 1]) * f, sg * t * e[..., 2]], -1)


#: The headlamp's outline: (metres round the face from the middle of the car, height), read off two photographs.
HEADLAMP = [(0.3130, 0.5985), (0.3140, 0.6055), (0.3180, 0.6130), (0.3250, 0.6220), (0.3455, 0.6470), (0.3790, 0.6705), (0.4180, 0.6875), (0.4560, 0.6975), (0.5120, 0.7065), (0.5780, 0.7120), (0.6400, 0.7120), (0.7300, 0.7090), (0.8450, 0.7015), (0.9110, 0.6910), (0.9460, 0.6800), (0.9620, 0.6710), (0.9740, 0.6550), (0.9740, 0.6250), (0.9660, 0.6040), (0.9540, 0.5935), (0.9250, 0.5910), (0.8600, 0.5880), (0.8080, 0.5850), (0.7480, 0.5810), (0.6840, 0.5795), (0.6200, 0.5795), (0.5600, 0.5805), (0.4450, 0.5810), (0.3450, 0.5835), (0.3300, 0.5852), (0.3215, 0.5876), (0.3158, 0.5922)]


# -- Bumpers: a profile carried round a plan line ----------------------------------
# Plan of the outermost line of each bumper, from the centre to the wheel arch.
# Half the car: x against z, by distance along the line.
front_plan = path([(2.345, 0.0), (2.342, 0.17), (2.331, 0.32), (2.308, 0.46), (2.283, 0.555), (2.250, 0.632), (2.205, 0.697), (2.145, 0.750), (2.075, 0.791), (1.99, 0.8225), (1.90, 0.8455), (1.80, 0.8655), (1.70, 0.8795), (1.60, 0.8865), (1.50, 0.8865)])
rear_plan = path([(-2.270, 0.0), (-2.268, 0.20), (-2.260, 0.36), (-2.246, 0.50), (-2.228, 0.605), (-2.201, 0.692), (-2.155, 0.762), (-2.090, 0.807), (-2.00, 0.8365), (-1.90, 0.8590), (-1.80, 0.8785), (-1.70, 0.8935), (-1.60, 0.9030), (-1.50, 0.9085), (-1.40, 0.9110)])


def round_plan(plan, u, s=1):
    """Position and outward direction on a plan line; u runs 0 (centre) to 1 (arch)."""
    e = 1e-4
    p = plan(u)
    a, b = plan(np.asarray(u) - e), plan(np.asarray(u) + e)
    d = unit2(b - a)
    n = np.stack([d[..., 1], -d[..., 0]], -1) * (1 if plan is front_plan else -1)
    # Square to the car at the middle, so the two halves meet.
    n[..., 1] *= smooth(p[..., 1] / 0.12)
    return p * np.array([1, s]), n * np.array([1, s])


# Profiles of the covers: distance out from the plan line, height; at the middle of the car
# and along its sides. All start above what shows and end in the lip under the car.
_front_mid = path([(-0.128, 0.720), (-0.114, 0.690), (-0.098, 0.655), (-0.080, 0.620), (-0.064, 0.590), (-0.049, 0.563), (-0.033, 0.540), (-0.018, 0.522), (-0.007, 0.507), (-0.001, 0.490), (0.0, 0.468), (-0.002, 0.440), (-0.007, 0.412), (-0.014, 0.385), (-0.022, 0.355), (-0.031, 0.322), (-0.041, 0.296), (-0.056, 0.273), (-0.080, 0.255), (-0.115, 0.246), (-0.160, 0.243)])
_front_end = path([(-0.040, 0.720), (-0.024, 0.690), (-0.012, 0.655), (-0.0045, 0.620), (-0.001, 0.590), (0.0, 0.563), (0.0, 0.540), (0.0, 0.522), (0.0, 0.507), (0.0, 0.490), (0.0, 0.468), (-0.001, 0.440), (-0.003, 0.412), (-0.005, 0.385), (-0.008, 0.355), (-0.012, 0.322), (-0.016, 0.296), (-0.024, 0.273), (-0.038, 0.254), (-0.060, 0.244), (-0.100, 0.241)])
_rear_mid = path([(-0.160, 0.7150), (-0.115, 0.7148), (-0.080, 0.7136), (-0.0610, 0.7105), (-0.0515, 0.7058), (-0.0465, 0.7000), (-0.0425, 0.6930), (-0.0375, 0.6850), (-0.0305, 0.6720), (-0.0180, 0.6480), (-0.0085, 0.6280), (-0.0030, 0.6130), (-0.0005, 0.598), (0.0, 0.580), (-0.0025, 0.556), (-0.007, 0.531), (-0.011, 0.507), (-0.0115, 0.484), (-0.0085, 0.462), (-0.0055, 0.440), (-0.006, 0.420), (-0.0105, 0.402), (-0.020, 0.382), (-0.037, 0.361), (-0.065, 0.342), (-0.105, 0.330), (-0.160, 0.326)])
_rear_end = path([(-0.064, 0.7600), (-0.046, 0.7420), (-0.033, 0.7220), (-0.022, 0.7020), (-0.013, 0.6820), (-0.007, 0.662), (-0.003, 0.642), (-0.001, 0.620), (0.0, 0.600), (0.0, 0.580), (-0.0015, 0.556), (-0.004, 0.531), (-0.007, 0.507), (-0.0085, 0.484), (-0.009, 0.462), (-0.009, 0.440), (-0.010, 0.420), (-0.0125, 0.402), (-0.0165, 0.382), (-0.022, 0.361), (-0.030, 0.340), (-0.045, 0.316), (-0.070, 0.300)])


_u = np.linspace(0, 1, 1500)
#: The front cover's upper pad ends in a ledge that stands out over the band below it. Its height, by
#: distance along the plan line, was read off a photograph from the front corner.
ledge_y = spline([(float(np.interp(z, front_plan(_u)[:, 1], _u)), y) for z, y in ((0.0, 0.5000), (0.342, 0.5005), (0.557, 0.4980), (0.709, 0.4955), (0.788, 0.5030), (0.838, 0.5160), (0.873, 0.5290))])


def _ledge(u, y, z):
    """How far the front cover stands in from its profile, under the ledge (and out, just over it)."""
    h = ledge_y(np.minimum(u, 0.93)) - y
    under = 0.0100 * smooth((h + 0.0022) / 0.0046) * (1 - 0.92 * smooth((h - 0.030) / 0.095))
    # The flat pad for a front plate.
    pad = 0.0042 * smooth((0.140 - np.abs(z)) / 0.007) * smooth((h - 0.004) / 0.008) * smooth((y - 0.386) / 0.010)
    over = 0.0030 * np.exp(-(((h + 0.012) / 0.017) ** 2))
    return (under - pad) * (1 - 0.35 * smooth((u - 0.80) / 0.15)) - over


def _hollow():
    """
    Round the headlamp the cover sinks from a soft fold back to the edge of the glass. Returns that
    edge, as (distance along the cover, height), and how far in the cover has to go at each point of it.
    """
    q = path(HEADLAMP + HEADLAMP[:1])(np.linspace(0, 1, 300))
    k = next(i for i, p in enumerate(q) if p[0] > 0.405)
    e = next(i for i, p in enumerate(q) if p[0] > 0.90 and p[1] < 0.5935)
    q = np.r_[q[k::-1], q[: e - 1 : -1]]
    glass = nose(q[:, 0] / nose_plan.length, q[:, 1])
    at, depth = [], []
    for g in glass:
        u, v = bumper_uv(True, float(g[2]), float(g[1]), whole=False)
        b = bumper(True, whole=False)(u, v)
        n = round_plan(front_plan, np.array(u))[1]
        at.append((u * front_plan.length, g[1]))
        depth.append((b - g)[[0, 2]] @ n - 0.0010)
    return np.array(at), np.array(depth)


def _sink(u, y, z):
    """How far in the cover goes at a place on it."""
    global _HOLLOW
    if _HOLLOW is None:
        at, depth = _hollow()
        keep = np.linspace(0, len(at) - 1, 40).round().astype(int)
        _HOLLOW = at[keep], depth[keep]
    at, depth = _HOLLOW
    q = np.stack([u * front_plan.length, y], -1).reshape(-1, 2)
    far = np.full(len(q), np.inf)
    deep = np.zeros(len(q))
    # Most of the cover is nowhere near.
    near = ((q > at.min(0) - 0.11) & (q < at.max(0) + 0.11)).all(1)
    if near.any():
        p = q[near][:, None]
        a, b = at[:-1], at[1:] - at[:-1]
        k = np.clip(((p - a) * b).sum(-1) / (b * b).sum(-1), 0, 1)
        d = ((p - a - k[..., None] * b) ** 2).sum(-1)
        w = 1 / (d + 4e-5) ** 2
        deep[near] = ((depth[:-1] + (depth[1:] - depth[:-1]) * k) * w).sum(-1) / w.sum(-1)
        far[near] = np.sqrt(d.min(-1))
    t = np.minimum(far.reshape(u.shape) / (0.034 + 0.010 * smooth((0.36 - z) / 0.05)), 5)
    return deep.reshape(u.shape) * 0.055 * np.log1p(np.exp((1 - t) / 0.055))


_HOLLOW = None
#: Height of the crease along the top of the rear cover.
REAR_CREASE = 0.6880


#: What each cover's top edge still has to go in to lie flush with the panel over it, by x.
_flush = {True: spline([(1.45, 0.0), (1.63, 0.0010), (1.70, 0.0006), (1.80, 0.0030), (1.90, 0.0050), (1.95, 0.0031), (2.00, 0.0), (2.60, 0.0)]), False: spline([(-2.60, 0.0), (-1.84, 0.0), (-1.80, 0.0026), (-1.74, 0.0088), (-1.65, 0.0096), (-1.53, 0.0024), (-1.40, 0.0)])}


def bumper(front, s=1, whole=True):
    """Surface of a bumper cover: u along the plan line from the middle, v down the profile."""
    plan, mid, end = (front_plan, _front_mid, _front_end) if front else (rear_plan, _rear_mid, _rear_end)
    sg = 1 if front else -1

    def fn(u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        p, n = round_plan(plan, np.abs(u))
        x = p[..., 0] * sg
        w = smooth(((2.27 if front else 2.215) - x) / (0.37 if front else 0.33))[..., None]
        q = mid(v) * (1 - w) + end(v) * w
        # The top edge tucks in to meet the wing and the quarter panel.
        tuck = 0.0135 * smooth((x - 1.66) / 0.20) * smooth((q[..., 1] - (0.535 if front else 0.60)) / 0.06)
        own = x > 1.45
        tuck = tuck + np.where(own, _flush[front](p[..., 0]), 0) * smooth((q[..., 1] - (0.545 if front else 0.605)) / 0.045)
        if front:
            step = _ledge(np.abs(u), q[..., 1], p[..., 1])
            if whole:
                step = step + _sink(np.abs(u), q[..., 1], p[..., 1])
            q = q - np.stack([step, 0 * step], -1)
        else:
            # A crease under the top edge, over which the cover stands a little proud. The edge dips for the plate's panel.
            y = q[..., 1]
            out = 0.0024 * smooth((y - REAR_CREASE + 0.0011) / 0.0022)
            dip = 0.0066 * smooth((0.2030 - np.abs(p[..., 1])) / 0.014) * smooth((y - 0.7000) / 0.0145)
            q = q + np.stack([out, -dip], -1)
        z = p[..., 1] + n[..., 1] * (q[..., 0] - tuck)
        return np.stack([p[..., 0] + n[..., 0] * q[..., 0], q[..., 1], np.where(u < 0, -z, z) * s], -1)

    return fn


def bumper_uv(front, z, y, whole=True):
    """Where on a bumper cover a given z and height lie."""
    fn, plan = bumper(front, whole=whole), front_plan if front else rear_plan
    u = np.interp(abs(z), plan(np.linspace(0, 1, 900))[:, 1], np.linspace(0, 1, 900)) if z else 0.0
    vs = np.linspace(0, 1, 500)
    v = 0.5
    for _ in range(12):
        q = fn(np.full(500, u), vs)
        v = float(np.interp(-y, -q[:, 1], vs))
        at = float(np.interp(v, vs, q[:, 2]))
        was, u = u, float(np.clip(u + (abs(z) - at) / plan.length, 0, 1))
        if abs(u - was) < 2e-7:
            break
    return (u if z >= 0 else -u), v


# -- Lamps ----------------------------------------------------------------------------
# Plan of the headlamp glass at its lower edge (y = 0.585), from the grille outwards.
nose_plan = path([(2.243, 0.0), (2.241, 0.15), (2.229, 0.31), (2.213, 0.41), (2.192, 0.51), (2.166, 0.60), (2.140, 0.668), (2.108, 0.723), (2.064, 0.768), (2.005, 0.8005), (1.930, 0.8245), (1.85, 0.844)])
# Tail lamp plan at y = 0.80, from the middle of the car.
tail_plan = path([(-2.162, 0.0), (-2.158, 0.20), (-2.147, 0.34), (-2.131, 0.45), (-2.114, 0.55), (-2.0935, 0.638), (-2.0635, 0.711), (-2.0145, 0.765), (-1.951, 0.8025), (-1.874, 0.8300), (-1.79, 0.852)])


def nose(a, y, out=0.0, s=1):
    """Headlamp face: a from the middle of the grille (0) round to the wing (1), leaning back with height."""
    a, y = np.broadcast_arrays(np.asarray(a, float), np.asarray(y, float))
    p = nose_plan(a)
    e = 1e-3
    d = unit2(nose_plan(a + e) - nose_plan(a - e))
    n = np.stack([d[..., 1], -d[..., 0]], -1)
    h = y - 0.585
    back = (0.40 * h + 1.05 * h * np.maximum(h, 0)) * np.clip(n[..., 0], 0, 1) ** 0.9
    under = 0.23 * h * np.clip(n[..., 1], 0, 1) + 1.2 * np.maximum(h, 0) ** 2 * np.clip(n[..., 1], 0, 1)
    return np.stack([p[..., 0] - back + n[..., 0] * out, y, s * (p[..., 1] - under + n[..., 1] * out)], -1)


def tail(a, y, out=0.0, s=1):
    """Tail lamp face: a from the middle of the car (0) round to the quarter panel (1)."""
    a, y = np.broadcast_arrays(np.asarray(a, float), np.asarray(y, float))
    p = tail_plan(a)
    e = 1e-3
    d = unit2(tail_plan(a + e) - tail_plan(a - e))
    n = np.stack([-d[..., 1], d[..., 0]], -1)
    back = np.clip(-n[..., 0], 0, 1)
    h = y - 0.80
    x = p[..., 0] + back * (0.030 * h + 0.10 * h * np.maximum(h, 0)) + n[..., 0] * out
    z = p[..., 1] - (1 - back) * (0.02 * np.maximum(h, 0) + 0.25 * np.maximum(h, 0) ** 2) + n[..., 1] * out
    return np.stack([x, y, s * z], -1)


def at_z(plan, z):
    """Where along a plan line it reaches a given z."""
    t = np.linspace(0, 1, 2001)
    return float(np.interp(z, plan(t)[:, 1], t))


def metric(face, plan):
    """The same face with metres along the plan line as its first parameter."""
    return lambda u, y, out=0.0: face(np.asarray(u, float) / plan.length, y, out)


def at_x(face, x, y, lo, hi):
    """Distance along a metric face where it reaches x at height y."""
    u = np.linspace(lo, hi, 1500)
    q = face(u, np.full(1500, y))[:, 0]
    return float(u[int(np.argmin(np.abs(q - x)))])


# -- Soft top ----------------------------------------------------------------------------
#: Its three bows: where each one crosses the car.
BOWS = (-0.165, -0.625, -1.045)


def _stretched():
    """The middle line of cloth pulled tight: a crisp ridge at each bow, hanging a little in between."""
    ends = [(0.205, 1.340), (0.110, 1.3625), (BOWS[0], 1.3965), (BOWS[1], 1.4010), (BOWS[2], 1.3425)]
    hang = [0.0010, 0.0060, 0.0100, 0.0095]
    x = np.arange(0.205, -1.045, -0.002)
    y = np.interp(-x, [-q[0] for q in ends], [q[1] for q in ends])
    for (a, _), (b, _), h in zip(ends, ends[1:], hang):
        t = np.clip((x - a) / (b - a), 0, 1)
        y -= 4 * h * t * (1 - t)
    # Over the last bow it turns down the back window to the belt.
    back = spline([(-1.00, 1.3462), (-1.045, 1.3425), (-1.085, 1.3290), (-1.13, 1.3035), (-1.22, 1.2475), (-1.32, 1.1925), (-1.42, 1.1455), (-1.52, 1.1130), (-1.60, 1.0940), (-1.672, 1.0830), (-1.74, 1.076)])
    x = np.r_[x, np.arange(-1.045, -1.745, -0.002)]
    y = np.r_[y, back(x[len(y) :])]
    x = np.r_[np.arange(0.305, 0.206, -0.002), x]
    y = np.r_[1.340 - (x[: len(x) - len(y)] - 0.205) * 0.24, y]
    # The bows are rails about as thick as a thumb, so the ridges are that round.
    k = np.exp(-0.5 * (np.arange(-20, 21) * 0.002 / 0.0085) ** 2)
    y = np.convolve(np.pad(y, 20, mode="edge"), k / k.sum(), "valid")
    keep = slice(4, None, 5)
    return spline(list(zip(x[keep], y[keep])))


roof_mid = _stretched()
#: The same line without the bows, for the part of the cloth that hangs below the shoulders.
_roof_calm = spline([(0.205, 1.340), (0.05, 1.369), (-0.165, 1.386), (-0.40, 1.3930), (-0.625, 1.3895), (-0.85, 1.3700), (-1.045, 1.3390), (-1.13, 1.3010), (-1.22, 1.2475), (-1.32, 1.1925), (-1.42, 1.1455), (-1.52, 1.1130), (-1.60, 1.0940), (-1.672, 1.0830), (-1.74, 1.076)])
#: The top of the black moulding it meets, running round the back of the car.
belt_y = spline([(-1.80, 1.084), (-1.672, 1.0830), (-1.64, 1.0790), (-1.59, 1.0720), (-1.544, 1.0630), (-1.463, 1.0470), (-1.37, 1.0330), (-1.26, 1.0215), (-1.14, 1.0120), (-0.90, 0.9900), (-0.63, 0.969), (0.0, 0.930), (0.65, 0.915)])
belt_z = spline([(-1.672, 0.0), (-1.669, 0.10), (-1.655, 0.205), (-1.627, 0.32), (-1.590, 0.435), (-1.544, 0.548), (-1.500, 0.625), (-1.450, 0.682), (-1.37, 0.732), (-1.26, 0.768), (-1.14, 0.7865), (-0.90, 0.797), (-0.63, 0.799), (0.0, 0.798), (0.65, 0.796)])
#: Flat across the bows, then tightly round and down to the belt.
_shape = path([(0.0, 1.0), (0.21, 0.9985), (0.42, 0.991), (0.565, 0.974), (0.655, 0.940), (0.712, 0.875), (0.752, 0.785), (0.794, 0.665), (0.842, 0.520), (0.893, 0.355), (0.946, 0.175), (1.0, 0.0)])
#: Rounder where it is drawn down on to the windscreen.
_shape_front = path([(0.0, 1.0), (0.21, 0.9950), (0.42, 0.976), (0.565, 0.944), (0.655, 0.905), (0.712, 0.848), (0.752, 0.775), (0.792, 0.665), (0.840, 0.520), (0.892, 0.355), (0.946, 0.175), (1.0, 0.0)])
_shape_rear = path([(0.0, 1.0), (0.20, 0.997), (0.40, 0.987), (0.56, 0.962), (0.655, 0.915), (0.722, 0.840), (0.778, 0.730), (0.830, 0.598), (0.880, 0.445), (0.926, 0.285), (0.966, 0.140), (1.0, 0.0)])


def roof(x, w, s=1):
    """The cloth: x along the car, w from the centre line (0) down to the belt (1)."""
    x, w = np.broadcast_arrays(np.asarray(x, float), np.asarray(w, float))
    a = np.abs(w)
    k = smooth((-0.62 - x) / 0.45)[..., None]
    q = _shape(a) * (1 - k) + _shape_rear(a) * k
    f = smooth((x + 0.16) / 0.30)[..., None]
    q = q * (1 - f) + _shape_front(a) * f
    b, z = belt_y(x), np.maximum(belt_z(x), 0)
    # The bows end at the shoulders.
    top = smooth((q[..., 1] - 0.62) / 0.30)
    c = _roof_calm(x) * (1 - top) + roof_mid(x) * top
    y = b + (c - b) * q[..., 1]
    # Narrower towards the windscreen.
    pinch = 1 - 0.042 * smooth((x + 0.25) / 0.45) * smooth((0.98 - a) / 0.3)
    return np.stack([x, y, np.sign(w) * q[..., 0] * z * pinch * s], -1)


def roof_w(x, z):
    """w at a given z."""
    t = np.linspace(0, 1, 400)
    q = roof(np.full(400, x), t)
    return float(np.interp(z, q[:, 2], t))


def roof_at(x, y):
    """w where the side of the cloth passes a given height."""
    t = np.linspace(0, 1, 600)
    q = roof(np.full(600, x), t)
    return float(np.interp(-y, -q[:, 1], t))

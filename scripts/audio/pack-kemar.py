"""Build Joyride's diffuse-field equalised, time-aligned headphone filters.

Source: Bill Gardner & Keith Martin, MIT Media Lab, 1994. See
public/assets/joyride/CREDITS.md for the source file and redistribution terms.
Requires NumPy, SciPy and h5py. No network, random seed or run-time Python.
"""
import argparse
import hashlib
from math import gcd
from pathlib import Path
import struct

import h5py
import numpy as np
from scipy import signal
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree

SOURCE = "2768ac841213a7ae11d1ea7fd0f25a69b39216102dc5dd913ea6ba0f0dc57e28"
ROWS = [56, 60, 72, 72, 72, 72, 72, 60, 56, 45, 36, 24, 12, 1]
RATE = 48000
TAPS = 128
FFT = 2048


def interaural_delay(h):
    """Positive for a source on the left. Subsample low-frequency correlation."""
    low = signal.sosfilt(signal.butter(5, 1600, fs=RATE, output="sos"), h)
    left, right = low
    lags = signal.correlate(right, left, mode="full")
    zero = len(left) - 1
    i = zero - 38 + lags[zero - 38:zero + 39].argmax()
    a, b, c = lags[i - 1:i + 2]
    if 2 * b <= a + c:
        raise ValueError("Indeterminate left-right arrival time")
    return i - zero + (c - a) / (2 * (2 * b - a - c))


def prepare(source):
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE:
        raise ValueError("Unexpected KEMAR file. For your own measurements use --personal.")
    with h5py.File(source) as f:
        assert f["Data.SamplingRate"][0] == 44100 and not f["Data.Delay"][:].any()
        az, el, _ = f["SourcePosition"][:].T
        h = signal.resample_poly(f["Data.IR"][:], 160, 147, axis=-1)
    assert h.shape[:2] == (sum(ROWS), 2)
    area = np.empty(len(el))
    for row, count in enumerate(ROWS):
        elevation = -40 + 10 * row
        mask = el == elevation
        # SOFA azimuth runs anticlockwise from the nose. Keep the original grid.
        np.testing.assert_allclose(az[mask], np.arange(count) * 360 / count, atol=0.01)
        area[mask] = (np.sin(np.deg2rad(min(90, elevation + 5))) -
                      np.sin(np.deg2rad(elevation - 5))) / count

    itd = np.array([interaural_delay(pair) for pair in h])
    assert 26 < np.max(itd) < 36 and np.all(np.isfinite(itd))
    return encode(np.abs(np.fft.rfft(h, FFT)), area, itd)


def encode(mag, area, itd):
    # Remove the common loudspeaker/ear colour, preserving the relative level
    # of each direction and ear. Never normalise left and right independently.
    rms = np.sqrt(np.average(np.mean(mag ** 2, axis=1), axis=0, weights=area))
    ref = gaussian_filter1d(rms, sigma=2.5)
    # Do not boost measurement noise below the loudspeaker band or above 18 kHz.
    response = mag / np.maximum(ref, 0.05)
    hz = np.fft.rfftfreq(FFT, 1 / RATE)
    blend = np.clip((hz - 70) / 130, 0, 1)
    response = (1 - blend) + blend * response
    response *= np.clip((21500 - hz) / 3000, 0, 1)
    # Factor out delay before interpolation. Minimum-phase HRIRs avoid the
    # comb notches created by interpolating wavefronts with different onsets.
    cep = np.fft.irfft(np.log(np.maximum(response, 0.0001)))
    cep[:, :, 1:FFT // 2] *= 2
    cep[:, :, FFT // 2 + 1:] = 0
    fir = np.fft.irfft(np.exp(np.fft.rfft(cep)))[:, :, :TAPS].copy()
    fir[:, :, -32:] *= np.cos(np.linspace(0, np.pi / 2, 32)) ** 2
    # Little endian int16 records. A Q9 sample offset, then L and R in Q13.
    packed = np.column_stack([itd * 512, fir.reshape(len(itd), -1) * 8192])
    if not np.isfinite(packed).all() or np.max(np.abs(packed)) >= 32767:
        raise ValueError("Ear response exceeds the filter format")
    return np.rint(packed).astype("<i2").tobytes()


def attr(obj, name, default=""):
    a = obj.attrs.get(name, default)
    return (a.decode() if isinstance(a, bytes) else str(a)).lower().strip()


def spherical(azimuth, elevation):
    az, el = np.deg2rad(azimuth), np.deg2rad(elevation)
    return np.column_stack((np.cos(az) * np.cos(el), np.sin(az) * np.cos(el), np.sin(el)))


def positions(ds):
    xyz = np.asarray(ds, dtype=float).reshape(-1, 3)
    kind = attr(ds, "Type", "cartesian")
    units = attr(ds, "Units", "metre").replace("meter", "metre")
    if not units.endswith(("metre", "metres")) or not np.isfinite(xyz).all():
        raise ValueError("Expected finite coordinates in metres for " + ds.name)
    if kind == "spherical" and units.startswith("degree"):
        return spherical(*xyz[:, :2].T) * xyz[:, 2:]
    if kind != "cartesian":
        raise ValueError("Expected Cartesian or spherical degree coordinates for " + ds.name)
    return xyz


def unit(v):
    length = np.linalg.norm(v)
    if not length > 1e-6:
        raise ValueError("Invalid listener orientation")
    return v / length


def personal(source):
    """Convert an individual free-field SOFA set without exporting its metadata."""
    with h5py.File(source) as f:
        if attr(f, "SOFAConventions") != "simplefreefieldhrir":
            raise ValueError("Expected a SimpleFreeFieldHRIR SOFA file")
        ir = f["Data.IR"]
        count, channels, taps = ir.shape
        if not (64 <= count <= 50000 and channels == 2 and 64 <= taps <= 4096):
            raise ValueError("Expected a stereo grid with 64–4096 taps per direction")
        rate = int(f["Data.SamplingRate"][0])
        if not 32000 <= rate <= 192000:
            raise ValueError("Unsupported measurement sampling rate")

        def fixed(name):
            values = positions(f[name])
            if not np.allclose(values, values[0], atol=1e-4):
                raise ValueError("The listener must be stationary")
            return values[0]

        # SOFA's default local axes are nose, left ear, crown.
        front = unit(fixed("ListenerView"))
        left = unit(np.cross(fixed("ListenerUp"), front))
        xyz = (positions(f["SourcePosition"]) - fixed("ListenerPosition")) @ np.column_stack(
            (front, left, np.cross(front, left)))
        distances = np.linalg.norm(xyz, axis=1)
        radius = np.median(distances)
        if len(xyz) != count or not 0.3 <= radius <= 10 or not np.allclose(distances, radius, rtol=.025):
            raise ValueError("Expected a single measurement distance between 0.3 and 10 m")
        ears = positions(f["ReceiverPosition"])
        if len(ears) != 2:
            raise ValueError("Expected two fixed receiver positions")
        order = np.argsort(-ears[:, 1])
        half = (ears[order[0], 1] - ears[order[1], 1]) * .5
        if not .05 <= half <= .12:
            raise ValueError("Expected left and right ears 10–24 cm apart")
        delay = np.broadcast_to(f["Data.Delay"][:], (count, 2))[:, order] * (RATE / rate)

        # Regrid magnitudes and timing separately. Mixing unaligned impulses
        # before removing their delays would produce artificial comb notches.
        az = np.concatenate([np.arange(n) * 360. / n for n in ROWS])
        el = np.repeat(np.arange(-40, 91, 10), ROWS)
        target = spherical(az, el)
        area = (np.sin(np.deg2rad(np.minimum(90, el + 5))) -
                np.sin(np.deg2rad(el - 5))) / np.repeat(ROWS, ROWS)
        dist, indices = cKDTree(xyz / distances[:, None]).query(target, k=4)
        if np.max(dist[:, 0]) > 2 * np.sin(np.deg2rad(9)):
            raise ValueError("Missing directions. Cover the full sphere from -40° to the zenith.")
        weights = 1 / np.maximum(dist, 1e-6) ** 2
        weights[dist[:, 0] < .0002] = [1, 0, 0, 0]
        weights /= weights.sum(axis=1)[:, None]

        # Only read the neighbours in use. Resample a small group at a time.
        used, remap = np.unique(indices.ravel(), return_inverse=True)
        mag = np.empty((len(used), 2, FFT // 2 + 1))
        itd = np.empty(len(used))
        g = gcd(RATE, rate)
        for start in range(0, len(used), 64):
            rows = used[start:start + 64]
            h = signal.resample_poly(ir[rows][:, order], RATE // g, rate // g, axis=-1)
            if h.shape[-1] < 80 or not np.isfinite(h).all():
                raise ValueError("Too few valid samples to estimate ear delays")
            itd[start:start + len(rows)] = [interaural_delay(pair) for pair in h]
            mag[start:start + len(rows)] = np.abs(np.fft.rfft(h, FFT))
        itd += delay[used, 1] - delay[used, 0]

    remap = remap.reshape(indices.shape)
    timing = (itd[remap] * weights).sum(axis=1)
    if not np.max(np.abs(timing)) < 46 or np.mean(timing * target[:, 1]) < 4:
        raise ValueError("Implausible or reversed left-right delays")
    spectrum = sum(mag[remap[:, i]] * weights[:, i, None, None] for i in range(4))
    # Some public sets are in pascals and others are normalised. Protect
    # the same relative lower bound across changes in microphone gain.
    scale = np.percentile(spectrum, 90)
    if not np.isfinite(scale) or scale < 1e-10:
        raise ValueError("No usable measured signal")
    data = encode(spectrum / scale, area, timing)
    fir = np.frombuffer(data, "<i2").reshape(len(area), -1)[:, 1:].reshape(-1, 2, TAPS) / 8192
    energy = (fir ** 2).sum(axis=-1)
    if energy.min() < 1e-5 or energy.max() > 10 or np.abs(fir).sum(axis=-1).max() > 16:
        raise ValueError("Ear filters are silent or too loud")
    return struct.pack("<4sff", b"JHR2", radius, half) + data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sofa", type=Path)
    parser.add_argument("--personal", type=Path, metavar="OUTPUT.jhr")
    args = parser.parse_args()
    try:
        if args.personal:
            target = args.personal
            if target.suffix.lower() != ".jhr" or target.resolve() == args.sofa.resolve():
                parser.error("Use a separate .jhr output file")
            data = personal(args.sofa)
        else:
            target = Path(__file__).resolve().parents[2] / "public/assets/joyride/kemar.bin"
            data = b"JHR1" + prepare(args.sofa)
        target.write_bytes(data)
    except (KeyError, ValueError, OSError) as error:
        parser.error(str(error))
    print(target.name, len(data), hashlib.sha256(data).hexdigest())

"""Build Joyride's diffuse-field equalised, time-aligned headphone filters.

Source: Bill Gardner & Keith Martin, MIT Media Lab, 1994. See
public/assets/joyride/CREDITS.md for the source file and redistribution terms.
Requires NumPy, SciPy and h5py. No network, random seed or run-time Python.
"""
import hashlib
from pathlib import Path
import sys

import h5py
import numpy as np
from scipy import signal
from scipy.ndimage import gaussian_filter1d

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
    return i - zero + (c - a) / (2 * (2 * b - a - c))


def prepare(source):
    assert hashlib.sha256(source.read_bytes()).hexdigest() == SOURCE, "Unexpected SOFA file"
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
    # Remove the common loudspeaker/ear colour, preserving the relative level
    # of each direction and ear. Never normalise left and right independently.
    mag = np.abs(np.fft.rfft(h, FFT))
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
    packed = np.column_stack([itd * 512, fir.reshape(len(el), -1) * 8192])
    assert np.max(np.abs(packed)) < 32767
    return np.rint(packed).astype("<i2").tobytes()


if __name__ == "__main__":
    data = prepare(Path(sys.argv[1]))
    target = Path(__file__).resolve().parents[2] / "public/assets/joyride/kemar.bin"
    target.write_bytes(b"JHR1" + data)
    print(target.name, target.stat().st_size, hashlib.sha256(target.read_bytes()).hexdigest())

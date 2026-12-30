"""Synthetic SOFA checks. Run with python3 scripts/audio/test_profiles.py."""
from pathlib import Path
import runpy
import struct
import tempfile
import unittest

import h5py
import numpy as np

pack = runpy.run_path(str(Path(__file__).with_name("pack-kemar.py")))


def synthetic(filename):
    # A rotated, translated listener, a non-KEMAR grid in reverse order,
    # right channel first and ITD in a separate 96 kHz sample-delay array.
    az = np.tile(np.arange(0, 360, 15), 10)
    el = np.repeat(np.arange(-45, 91, 15), 24)
    xyz = pack["spherical"](az, el)[::-1]
    side = xyz[:, 1]
    impulse = np.zeros((len(side), 2, 256))
    impulse[:, 0, 25] = 1 - 0.35 * side
    impulse[:, 1, 25] = 1 + 0.35 * side
    with h5py.File(filename, "w") as f:
        f.attrs["SOFAConventions"] = "SimpleFreeFieldHRIR"
        f["Data.IR"] = impulse
        f["Data.SamplingRate"] = [96000]
        f["Data.Delay"] = np.column_stack((30 + 30 * side, 30 - 30 * side))
        f["ListenerPosition"] = [[1, 2, 0]]
        f["ListenerView"] = [[0, 1, 0]]
        f["ListenerUp"] = [[0, 0, 1]]
        f["ReceiverPosition"] = [[[0], [-0.081], [0]], [[0], [0.081], [0]]]
        f["SourcePosition"] = [1, 2, 0] + 1.8 * np.column_stack((-side, xyz[:, 0], xyz[:, 2]))


class ProfileTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.source = Path(folder.name) / "test.sofa"
        synthetic(self.source)

    def test_regrid(self):
        encoded = pack["personal"](self.source)
        tag, distance, ear = struct.unpack("<4sff", encoded[:12])
        self.assertEqual(tag, b"JHR2")
        self.assertAlmostEqual(distance, 1.8)
        self.assertAlmostEqual(ear, 0.081)
        data = np.frombuffer(encoded, "<i2", offset=12).reshape(710, 257)
        # The 0° elevation row has 72 measurements starting at the nose.
        front = sum(pack["ROWS"][:4])
        for offset, delay in ((0, 0), (18, 30), (36, 0), (54, -30)):
            row = data[front + offset]
            self.assertAlmostEqual(row[0] / 512, delay)
            left, right = np.linalg.norm(row[1:].reshape(2, 128).astype(float), axis=1)
            if delay:
                self.assertGreater((left - right) * np.sign(delay), 2000)
        self.assertLess(abs(data[-1, 0]), 2)
        self.assertLess(np.max(np.abs(np.diff(data[front:front + 72, 0] / 512))), 6)

    def test_rejects_multiple_distances(self):
        with h5py.File(self.source, "r+") as f:
            f["SourcePosition"][0, 2] = 3
        with self.assertRaisesRegex(ValueError, "measurement distance"):
            pack["personal"](self.source)

    def test_rejects_accidental_replacement_of_default(self):
        with self.assertRaisesRegex(ValueError, "Unexpected KEMAR"):
            pack["prepare"](self.source)

    def test_rejects_incomplete_coverage(self):
        with h5py.File(self.source, "r+") as f:
            f["SourcePosition"][:] = [1, 3.8, 0]
        with self.assertRaisesRegex(ValueError, "Missing directions"):
            pack["personal"](self.source)


if __name__ == "__main__":
    unittest.main()

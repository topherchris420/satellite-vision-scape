"""The whole car as a list of (material, owner, mesh), in car space."""
import numpy as np
import body, lamps, trim, wheels, cabin
from kit import Mesh, merge, turn

#: What moves on its own. Everything else is the body.
OWNERS = {-1: "body", 0: "wheel", 4: "steering", 5: "tach", 6: "speedo", 7: "door_left", 8: "door_right"}
from wheels import FRONT_X, REAR_X, TRACK, R as RADIUS


def parts():
    """One mesh for each owner and material. Owner 0 is one wheel about its own hub."""
    found = {}
    for mod in (body, lamps, trim, cabin):
        for mat, owner, m in mod.build():
            found.setdefault((owner, mat), []).append(m)
    for mat, owner, m in wheels.calipers() + wheels.build():
        found.setdefault((owner, mat), []).append(m)
    return {k: merge(v) for k, v in sorted(found.items())}


def placed(m, k):
    """The wheel at corner k: front right, rear right, front left, rear left."""
    x, z = ((FRONT_X, TRACK), (REAR_X, TRACK), (FRONT_X, -TRACK), (REAR_X, -TRACK))[k]
    return (m if z > 0 else turn(m, "y", np.pi)).move((x, RADIUS, z))


def standing(car=None):
    """The car on its four wheels, by material."""
    out = {}
    for (owner, mat), m in (car or parts()).items():
        for q in [placed(m, k) for k in range(4)] if owner == 0 else [m]:
            out.setdefault(mat, []).append(q)
    return {k: merge(v) for k, v in out.items()}

import { Vector3, type Quaternion } from "three";
import { CARS, type Frame, type Wheel } from "../structure";
import { CAPACITY } from "./hrtf";
import type { Soundstage } from "./mixer";
import { burst, ping } from "./voices";

// Seven individual links per upright. The two extra bits latch loss of
// pressure and a permanently shortened strut, not normal suspension travel.
const FLAT = 1 << 8,
  BUCKLED = 1 << 9;
function failures(f: Frame, w: Wheel) {
  let bits = (w.pressure < 0.5 ? FLAT : 0) | (w.strutSet >= 0.012 ? BUCKLED : 0);
  for (let k = 0; k < w.links.length; k++) if (f.net.broken[w.links[k]]) bits |= 1 << k;
  return bits;
}
type Stage = Pick<Soundstage, "once" | "count">;

/** Interpolated frames share the underlying lattice. Key by that lattice
 * so transferring the driven car to a wreck cannot fire the same snap twice. */
export class FailureSounds {
  private heard = new WeakMap<Frame["net"], Uint16Array>();
  private readonly source = new Vector3();
  private readonly offset = new Vector3();

  reset() {
    this.heard = new WeakMap();
  }
  seek(f: Frame) {
    this.heard.set(
      f.net,
      Uint16Array.from(f.wheels, (w) => failures(f, w)),
    );
  }

  play(
    stage: Stage,
    noise: AudioBuffer,
    f: Frame,
    centre: Vector3,
    turn: Quaternion,
    eye: Vector3,
    pace: number,
    own = false,
  ) {
    const { net, wheels } = f;
    let masks = this.heard.get(net);
    if (!masks) this.heard.set(net, (masks = new Uint16Array(wheels.length)));
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      const bits = failures(f, w),
        fresh = bits & ~masks[i];
      masks[i] |= bits;
      if (!fresh) continue;
      // A wheel can tear several links in one audio frame. Emit one
      // metallic attack at the first failed pickup and reserve space
      // for sheet metal, glass and the player's tyres in a pile-up.
      const emit = (index: number) => {
        const j = index * 3;
        const p = this.source.fromArray(net.rest, j).add(this.offset.fromArray(f.offset, j));
        if (own) p.y += CARS[f.kind].lift;
        p.applyQuaternion(turn).add(centre);
        return p.distanceToSquared(eye) < 44 ** 2 && stage.count < CAPACITY - (own ? 3 : 8);
      };
      const k = w.links.findIndex((_, k) => fresh & (1 << k));
      if (k >= 0 || fresh & BUCKLED) {
        const bar = k >= 0 ? net.beams[w.links[k]] : null;
        if (emit(bar ? bar.b : w.tower)) {
          const pitch = pace * (k === 3 ? 1.3 : k < 0 ? 0.73 : 1);
          stage.once(
            this.source,
            { radius: 12, bounce: true, level: w.detached ? 0.8 : 0.52, own },
            0.43,
            (v) => {
              burst(v, noise, 7400 * pitch, 1300 * pitch, 0.31, 0.001, 0.062, 0, "bandpass");
              ping(v, 926 * pitch, 475 * pitch, 0.095, 0.13);
              ping(v, 297 * pitch, 83 * pitch, 0.13, 0.18, 0.024);
            },
          );
        }
      }
      // A tyre can go flat with the steering and damper still intact.
      if (fresh & FLAT && emit(w.detached ? w.pivots[0] : w.outer)) {
        stage.once(this.source, { radius: 9, bounce: true, level: 0.65, own }, 0.64, (v) => {
          ping(v, 162 * pace, 43, 0.21, 0.115);
          burst(v, noise, 5400 * pace, 660, 0.42, 0.001, 0.109);
          burst(v, noise, 7400 * pace, 2100 * pace, 0.16, 0.012, 0.54, 0.024, "bandpass");
        });
      }
    }
  }
}

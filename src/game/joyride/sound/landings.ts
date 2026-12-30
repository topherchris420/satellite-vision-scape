import type { Vector3 } from "three";
import type { Landing } from "../wreckArt";
import { CAPACITY } from "./hrtf";
import type { Soundstage, Voice } from "./mixer";
import { burst, ping } from "./voices";

const parts = ["wheel", "panel", "bumper", "shard"] as const;
const range = { wheel: 13, panel: 10, bumper: 9, shard: 6 };
const interval = { wheel: 0.078, panel: 0.096, bumper: 0.12, shard: 0.054 };

/** Choose a real contact for each material. A shower of glass may make
 * hundreds of contacts, but it must leave the other inlets free for a crash. */
export class LandingSounds {
  private readonly next = { wheel: 0, panel: 0, bumper: 0, shard: 0 };

  reset() {
    for (const piece of parts) this.next[piece] = 0;
  }

  play(
    stage: Soundstage,
    noise: AudioBuffer,
    hits: readonly Landing[],
    eye: Vector3,
    pace: number,
  ) {
    if (!hits.length) return;
    const now = stage.ctx.currentTime;
    let free = CAPACITY - 12 - stage.count;
    for (const piece of parts) {
      if (free <= 0) break;
      if (this.next[piece] > now) continue;
      const radius = range[piece];
      let peak = 0.095;
      let chosen: Landing | undefined;
      for (const hit of hits) {
        if (hit.piece !== piece) continue;
        const distance2 = hit.p.distanceToSquared(eye);
        if (distance2 > 42 ** 2) continue;
        const strength = Math.min(1, hit.push / 9) / Math.sqrt(1 + distance2 / (radius * radius));
        if (strength > peak) {
          peak = strength;
          chosen = hit;
        }
      }
      if (!chosen) continue;
      this.next[piece] = now + interval[piece];
      const force = Math.min(1, chosen.push / 9);
      stage.once(chosen.p, { radius, level: force, bounce: true }, 0.37, (voice) =>
        knock(voice, noise, piece, pace),
      );
      free--;
    }
  }
}

function knock(v: Voice, noise: AudioBuffer, piece: Landing["piece"], pace: number) {
  const pitch = pace * (0.94 + 0.12 * ((v.serial * 0.619) % 1));
  if (piece === "wheel") {
    ping(v, 115 * pitch, 61 * pitch, 0.21, 0.16);
    burst(v, noise, 1220 * pitch, 170, 0.24, 0.002, 0.2);
  } else if (piece === "shard") {
    burst(v, noise, 7900 * pitch, 3350 * pitch, 0.123, 0.001, 0.125, 0, "bandpass");
    ping(v, 3840 * pitch, 3760 * pitch, 0.024, 0.18);
    ping(v, 6370 * pitch, 6160 * pitch, 0.015, 0.105, 0.008);
  } else {
    const note = (piece === "bumper" ? 340 : 196) * pitch;
    burst(v, noise, 3980 * pitch, 580 * pitch, 0.18, 0.003, 0.22, 0, "bandpass");
    ping(v, note, note * 0.82, 0.075, 0.28);
    ping(v, note * 2.74, note * 2.41, 0.031, 0.255, 0.013);
    ping(v, note * 5.1, note * 4.9, 0.018, 0.13);
  }
}

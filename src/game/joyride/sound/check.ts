import { Matrix4, Quaternion, Vector3 } from "three";
import { GameAudio } from "../../audio/GameAudio";
import { heading, path } from "../course";
import type { Settings } from "../settings";
import { Soundstage } from "./mixer";
import { MIX_OPTIONS } from "./hrtf";
import { aircraftSound, burst, crush, passing, ping, powertrain, siren } from "./voices";

export const CHECK_SECONDS = 12;
export type Listening = { renderer: string; cue: string; elapsed: number };
type Preferences = Pick<Settings, "audioMode" | "headSize">;
const car = { level: 1, radius: 10, bounce: true };
const sirenSend = { ...car, radius: 17 };
const yelp = siren(1);
const scene = { car: { s: 640 }, water: 0.42, takedown: null };

/**
 * A listener standing under the course's first gantry. Uses the same voices,
 * spatial renderer, output gain and limiter as a run. No recording or music.
 * Kept separate from the paused graph so testing never advances the chase.
 * Call from a click so browsers can open the output device.
 */
export function listen(
  preferences: Preferences,
  report: (value: Listening | "unavailable" | null) => void,
) {
  const audio = new GameAudio();
  try {
    audio.unlock(MIX_OPTIONS);
  } catch {
    audio.dispose();
    return null;
  }
  const ctx = audio.context;
  if (!ctx || !audio.sfxBus || !audio.noiseBuffer) {
    audio.dispose();
    return null;
  }
  const stage = new Soundstage(ctx, audio.sfxBus);
  const step = driveBy(stage, audio.noiseBuffer);
  const configure = ({ audioMode, headSize }: Preferences) => stage.configure(audioMode, headSize);
  configure(preferences);
  step(0);

  let frame = 0;
  let done = false;
  let stamp = -1;
  const start = ctx.currentTime;
  const close = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    stage.dispose();
    audio.dispose();
  };
  const failed = () => {
    if (done) return;
    close();
    report("unavailable");
  };
  const timeout = window.setTimeout(failed, 3000);
  void ctx.resume().then(() => clearTimeout(timeout), failed);

  const tick = () => {
    if (done) return;
    const time = ctx.currentTime - start;
    if (time >= CHECK_SECONDS || document.hidden) {
      close();
      report(null);
      return;
    }
    step(time);
    const next = Math.floor(time * 10);
    if (next !== stamp) {
      stamp = next;
      const cue =
        time < 3.4
          ? "Engine on the left"
          : time < 6.4
            ? "Siren on the right"
            : time < 9.8
              ? "Helicopter overhead"
              : time < 10.2
                ? "Impact ahead"
                : "Glass to the left";
      report({ renderer: stage.renderer, cue, elapsed: next / 10 });
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return { configure, close };
}

/** Advance the test on the audio clock. Also used for offline output checks. */
export function driveBy(stage: Soundstage, buffer: AudioBuffer) {
  let now = 0;
  const banks = ([-1, 1] as const).map((side) => ({ side, engine: powertrain(side, () => now) }));
  const motor = passing(buffer);
  const rotor = aircraftSound(buffer);
  const camera = {
    position: path(scene.car.s, 0, 1.62),
    quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -heading(scene.car.s)),
  };
  const aircraft = new Matrix4()
    .makeRotationFromQuaternion(camera.quaternion)
    .multiply(new Matrix4().makeRotationY(Math.atan2(28, -20)));
  const position = new Vector3();
  const at = (x: number, y: number, z: number) =>
    position
      .set(x, y - camera.position.y, z)
      .applyQuaternion(camera.quaternion)
      .add(camera.position);
  let hit = false;
  let glass = 0;
  let last = 0;
  return (time: number) => {
    stage.begin(scene, camera, time - last, "Check");
    last = time;
    if (time >= 0.35 && time < 3.6) {
      const z = (time - 1.95) * 38;
      stage.loop("left", at(-3.25, 0.76, z), car, motor, {
        hz: 128,
        gain: 0.18,
        cutoff: 1380,
        pace: 1,
      });
      now = stage.ctx.currentTime + 0.009;
      for (const { side, engine } of banks)
        stage.loop("exhaust" + side, at(-3.25 + side * 0.627, 0.29, z - 3.25), car, engine, {
          hz: 76 + 5 * time,
          gain: 0.18,
          cutoff: 1610,
          pace: 1,
          at: now,
        });
    }
    if (time >= 3.15 && time < 6.7) {
      const z = (4.9 - time) * 43;
      stage.loop("right", at(3.5, 0.8, z - 1.24), car, motor, {
        hz: 151,
        gain: 0.146,
        cutoff: 1160,
        pace: 1,
      });
      stage.loop("siren", at(3.5, 1.95, z), sirenSend, yelp, {
        hz: 890,
        rate: 0.74,
        gain: 0.086,
        cutoff: 245,
        pace: 1,
      });
    }
    if (time >= 6.05 && time < 10.5) {
      const t = time - 8.1;
      aircraft.setPosition(at(t * 28, 13.75, -t * 20));
      rotor(stage, aircraft, 34.4, 1, 0.24);
    }
    if (!hit && time >= 9.85) {
      hit = true;
      stage.once(at(4, 0.84, -5), { ...car, level: 0.57 }, 0.94, (v) =>
        crush(v, buffer, 0.86, "steel", 1),
      );
    }
    // Pieces hit separate points on the road, scattering towards the left.
    while (glass < 5 && time >= 10.04 + glass * 0.16) {
      const i = glass++;
      stage.once(at(2.2 - i * 1.6, 0.08, -3.1 + i * 1.4), car, 0.47, (v) => {
        burst(v, buffer, 7500, 3600, 0.108 - i * 0.011, 0.002, 0.17, 0, "bandpass");
        ping(v, 3127 - i * 307, 2461 - i * 303, 0.051, 0.27);
      });
    }
    stage.end();
  };
}

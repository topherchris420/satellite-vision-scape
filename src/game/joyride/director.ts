import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import { groundHeight, inYard, path, RAMPS } from "./course";
import type { JoyrideState, Wreck } from "./model";

/**
 * Decides how fast time runs and where a big hit is seen from. It reads the
 * run and never writes to it: the clock that the records are kept by is the
 * race's own, so slow motion costs nothing and gains nothing.
 */
const SLOW = 0.28;
/** Seconds of your own time that a takedown is shown for, and until the next may be. */
const SHOWN = 0.62;
/** From here the road is sharp, the driving HUD is back and the lens settles. */
const RETURN = 0.32;
const REST = 4;
const PUNCH = 0.12;

export type Cut = "takedown" | "crash";
export interface Choice {
  reducedMotion: boolean;
  /** Leave the car to show a takedown. */
  cuts: boolean;
  /** The boost is held. In a crash that stretches time, to aim the wreck. */
  hold: boolean;
  /** Hood, cockpit and looking back must cut directly to their own pose. */
  mounted?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
/** Nowhere a camera can stand: inside a ramp or the containers behind it. */
const shut = (s: number) => RAMPS.some((r) => s > r.s - r.length - 3 && s < r.blockade + 6);

const other = new Vector3();
/** How high a camera at `eye` has to be to clear the nearest car, on its wheels or not. */
export function over(state: JoyrideState, eye: Vector3, subject?: Wreck): number {
  let top = eye.y;
  const clear = (x: number, y: number, z: number, half: number) => {
    if (Math.hypot(x - eye.x, z - eye.z) < 3.9 && y + half + 1 > eye.y && y - half - 1 < eye.y)
      top = Math.max(top, y + half + 1);
  };
  const game = state.takedown!;
  for (const o of [state.car, ...state.police, ...game.civilians]) {
    if (!o.active || (o === state.car && game.crash)) continue;
    const { x, y, z } = path(o.s, o.x, o.y + 1, other);
    clear(x, y, z, 1.1);
  }
  for (const { id, body, reach } of game.wrecks)
    if (id !== subject?.id) clear(body.p.x, body.p.y, body.p.z, reach.y);
  return top;
}

export function director() {
  let clock = 0,
    heard = 0,
    last = -1,
    pace = 1,
    crashed = -1,
    dip = -9,
    cut: { wreck: number; since: number; side: number; returned: boolean } | null = null,
    rested = -9,
    /** How far the crash camera has been lifted over something. */
    lift = 0;
  /** From the wreck to the crash camera: along, across, up. */
  const off = new Vector3();
  const eye = new Vector3(),
    look = new Vector3(),
    facing = new Matrix4(),
    turn = new Quaternion();

  function reset() {
    heard = clock = 0;
    last = crashed = -1;
    dip = rested = -9;
    pace = 1;
    cut = null;
  }
  const find = (state: JoyrideState, id: number) =>
    state.takedown?.wrecks.find((w) => w.id === id) ?? null;

  /** Keep the original eligibility: it also determines slow motion and the film ghost's timing. */
  function stage(state: JoyrideState, w: Wreck) {
    const side = Math.sign(state.car.x - w.x) || 1;
    const open = [9.5, -8.5].some((d) => !shut(w.body.s + d) && !shut(w.body.s + d + 6));
    if (!open || Math.abs(w.body.s - state.car.s) > 45) return null;
    // A distant hit or one beyond a blockade isn't worth turning away from the road.
    const { s, x } = state.car;
    const returned = Math.abs(w.body.s - s) > 12 || shut(s - 8.5) || inYard(s, x);
    return { wreck: w.id, since: clock, side, returned };
  }

  return {
    reset,
    get cut(): Cut | null {
      return crashed >= 0 ? "crash" : cut && !cut.returned ? "takedown" : null;
    },
    get hudCut(): Cut | null {
      return cut && clock - cut.since >= RETURN ? null : this.cut;
    },
    /** How fast the race runs for the next `dt` seconds of the player's own time. */
    pace(state: JoyrideState, dt: number, choice: Choice): number {
      const game = state.takedown;
      if (state.elapsed < last) reset();
      last = state.elapsed;
      clock += dt;
      if (!game) return 1;
      const fresh = heard < game.log.length ? game.log.at(-1)! : null;
      heard = game.log.length;
      if (choice.reducedMotion || (!choice.cuts && !game.crash && (cut || clock - dip < PUNCH))) {
        cut = null;
        dip = -9;
        crashed = -1;
        return (pace = 1);
      }
      if (game.crash) {
        if (crashed < 0) {
          crashed = clock;
          off.set(-7.4, state.car.x * -0.05, 2.7);
          lift = 0;
        }
        cut = null;
      } else crashed = -1;
      if (fresh) {
        const w = find(state, fresh.wreck);
        const ready = choice.cuts && crashed < 0 && clock - rested > REST && !cut;
        const next = ready && w && fresh.how !== "pileup" ? stage(state, w) : null;
        if (next) cut = next;
        else if (choice.cuts && !cut && crashed < 0 && clock - dip > 1) dip = clock;
      }
      if (cut && (clock - cut.since > SHOWN || !find(state, cut.wreck))) {
        cut = null;
        rested = clock;
      }
      // Don't fly through the car or spin round to a rear view. The timing of
      // the next hit stays the same whichever view the player has selected.
      if (cut && choice.mounted && clock - cut.since >= RETURN) cut.returned = true;
      let goal = 1;
      // Let the camera follow the impact, but restore real time during the shot.
      if (crashed >= 0) goal = clock - crashed < PUNCH ? SLOW : choice.hold ? 0.42 : 1;
      else if (clock - (cut?.since ?? dip) < PUNCH) goal = SLOW;
      pace += (goal - pace) * (1 - Math.exp(-dt * (goal < pace ? 32 : 18)));
      return pace;
    },
    /**
     * The caller supplies this frame's driving pose. Return the distance to
     * focus on, or zero for a sharp road (including during the handoff).
     */
    frame(state: JoyrideState, dt: number, camera: PerspectiveCamera): number {
      const mine = crashed >= 0 ? state.takedown?.crash?.wreck : null;
      const w = mine ?? (cut && !cut.returned && find(state, cut.wreck));
      if (!w) return 0;
      const { p } = w.body;
      const portrait = Math.max(0, 1 - camera.aspect);
      if (mine) {
        // Behind and above, where you can see what to steer it into.
        const k = 1 - Math.exp(-dt * 3);
        off.x += (-8.4 - portrait * 3 - off.x) * k;
        off.y += (clamp(-w.x * 0.35, -2.4, 2.4) - off.y) * k;
        off.z += (2.3 - off.z) * k;
        path(w.body.s + off.x, clamp(w.x + off.y, -6.6, 6.6), 0, eye);
        eye.y = Math.max(eye.y + 1.1, eye.y + p.y * 0.45 + off.z);
        const up = over(state, eye, w) - eye.y;
        // Up at once, down gently.
        lift = Math.max(up, lift + (up - lift) * k * 0.7);
        eye.y += lift;
        look.copy(p).lerp(path(w.body.s + 9, w.x * 0.8, 0.6), 0.22);
        camera.fov = 56 + portrait * 25;
        camera.position.copy(eye);
        camera.up.set(0, 1, 0);
        camera.lookAt(look);
        return Math.max(1.5, eye.distanceTo(p));
      }

      // Stay behind the pair, facing down the road. Let a wreck fall out of
      // the shot instead of dragging the driver backwards to follow it.
      const c = state.car;
      const behind = c.s - w.body.s;
      const s = c.s - 8.5 - portrait * 3 - clamp(behind, 0, 3);
      const x = clamp((c.x + w.x) * 0.5 - cut!.side * 1.2, -6.2, 6.2);
      path(s, x, Math.max(c.y + 1.9, groundHeight(s, x) + 1.1), eye);
      eye.y = over(state, eye);
      path(c.s, c.x, c.y + 0.7, look).lerp(p, 0.66 * clamp((12 - behind) / 7, 0, 1));

      // Ease into the *live* camera, including a bend, shake, boost or wide
      // lens. No frozen world-space endpoint or extra time away from the road.
      const age = clock - cut!.since;
      const t = clamp((age - RETURN) / (SHOWN - RETURN), 0, 1);
      const weight = 1 - t * t * (3 - 2 * t);
      const fov = 49 + portrait * 25;
      camera.fov += (fov - camera.fov) * weight;
      camera.position.lerp(eye, weight);
      turn.setFromRotationMatrix(facing.lookAt(eye, look, camera.up));
      camera.quaternion.slerp(turn, weight);
      return age >= RETURN ? 0 : Math.max(1.5, eye.distanceTo(p));
    },
  };
}

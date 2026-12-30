import type { JoyrideState } from "./model";

/** What the mixer lends: filtered noise, a pitched note and a blow on steel. */
export interface Kit {
  ctx: AudioContext;
  bus: AudioNode;
  rush(from: number, to: number, peak: number, attack: number, length: number, delay?: number): void;
  note(frequency: number, peak: number, length: number, type?: OscillatorType): void;
  strike(speed: number): void;
  explosion(gap: number, direct: boolean): void;
} // prettier-ignore

/** The sound of a fight: metal, glass, horns, and the drop as time slows. */
export function uproar() {
  let bangs = 0,
    wins = 0,
    near = 0,
    wrecks = 0,
    crashed = false,
    ready = 0,
    slow = 1;
  const honked = new Set<number>();
  function reset() {
    bangs = wins = near = wrecks = ready = 0;
    crashed = false;
    slow = 1;
    honked.clear();
  }

  /** A low note sliding from one pitch to another: felt before it is heard. */
  function slide({ ctx, bus }: Kit, from: number, to: number, peak: number, length: number) {
    const now = ctx.currentTime;
    const tone = ctx.createOscillator();
    const level = ctx.createGain();
    tone.frequency.setValueAtTime(from, now);
    tone.frequency.exponentialRampToValueAtTime(to, now + length * 0.8);
    level.gain.setValueAtTime(0.0001, now);
    level.gain.exponentialRampToValueAtTime(peak, now + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, now + length);
    tone.connect(level).connect(bus);
    tone.onended = () => level.disconnect();
    tone.start(now);
    tone.stop(now + length + 0.05);
  }

  /** Two notes that do not quite agree, bent as the car goes by. */
  function horn({ ctx, bus }: Kit, big: boolean, closing: number, pan: number) {
    const now = ctx.currentTime;
    const level = ctx.createGain();
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    const length = 0.75;
    level.gain.setValueAtTime(0.0001, now);
    level.gain.exponentialRampToValueAtTime(0.07, now + 0.03);
    level.gain.setValueAtTime(0.07, now + length * 0.6);
    level.gain.exponentialRampToValueAtTime(0.0001, now + length);
    level.connect(side).connect(bus);
    const bend = 1 + Math.min(0.2, closing / 343);
    for (const f of big ? [196, 233] : [392, 494]) {
      const tone = ctx.createOscillator();
      tone.type = "sawtooth";
      tone.frequency.setValueAtTime(f * bend, now);
      tone.frequency.setTargetAtTime(f / bend, now + length * 0.55, 0.07);
      tone.connect(level);
      tone.start(now);
      tone.stop(now + length + 0.05);
      if (f < 200 || f === 392) tone.onended = () => side.disconnect();
    }
  }

  return {
    reset,
    update(state: JoyrideState, kit: Kit, pace: number) {
      const game = state.takedown;
      if (!game) return;
      const { car, elapsed } = state;
      const { currentTime: now } = kit.ctx;
      // Metal, as loud as it is close. A pile-up is many of these: keep them apart.
      for (; bangs < game.bangs.length; bangs++) {
        const b = game.bangs[bangs];
        const from = game.wrecks.find((w) => Math.hypot(w.body.p.x - b.p.x, w.body.p.z - b.p.z) < 5);
        const gap = from ? Math.hypot(from.body.s - car.s, from.x - car.x) : 60;
        const loud = b.force / (1 + (gap / 26) ** 2);
        if (loud < 0.05 || now < ready) continue;
        ready = now + 0.045;
        kit.strike(4 + 26 * loud);
        if (loud > 0.3) kit.rush(5200, 2400, 0.09 * loud, 0.01, 0.55, 0.03);
      } // prettier-ignore
      for (const w of game.wrecks) {
        if (w.id < wrecks) continue;
        wrecks = w.id + 1;
        if (w.burning) kit.explosion(Math.hypot(w.body.s - car.s, w.x - car.x), false);
      }
      if (game.log.length > wins) {
        const { chain, how } = game.log.at(-1)!;
        wins = game.log.length;
        // Each link of a chain is a step higher.
        const root = 55 * 2 ** (Math.min(chain - 1, 7) / 12);
        slide(kit, root * 3, root * 0.8, how === "pileup" ? 0.3 : 0.6, 0.9);
        for (const [i, step] of [1, 1.5, 2].entries())
          kit.note(root * 4 * step, 0.05 - i * 0.008, 0.32 + i * 0.1, "sawtooth");
        kit.rush(300, 4200, 0.12, 0.16, 0.2);
      }
      if (!!game.crash !== crashed) {
        crashed = !!game.crash;
        if (crashed) {
          slide(kit, 130, 24, 0.85, 1.4);
          kit.rush(6000, 140, 0.55, 0.004, 1.3);
          kit.rush(5400, 7200, 0.14, 0.02, 0.9, 0.06);
        } else kit.rush(260, 2600, 0.16, 0.3, 0.42);
      }
      if (game.nearMisses > near) kit.rush(420, 1900, 0.3, 0.07, 0.24);
      near = game.nearMisses;
      // The drop into slow motion, once each time.
      if (pace < 0.5 && slow >= 0.5) kit.rush(2400, 90, 0.2, 0.05, 0.7);
      slow = pace;
      // An oncoming driver sees you before you reach them.
      for (const c of game.civilians) {
        const ahead = c.s - car.s;
        if (c.speed > 0 || ahead < 0 || ahead > 62 || Math.abs(c.x - car.x) > 2.9) continue;
        if (honked.has(c.id) || game.crash) continue;
        honked.add(c.id);
        horn(kit, c.kind === "truck", car.speed - c.speed, Math.max(-0.7, Math.min(0.7, (c.x - car.x) * 0.3)));
      } // prettier-ignore
      if (elapsed < 0.1) honked.clear();
    },
  };
}

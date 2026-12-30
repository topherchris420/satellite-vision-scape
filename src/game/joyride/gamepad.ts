import type { JoyrideInput } from "./model";

/** The parts of the Gamepad API used here, so tests can hand in a plain object. */
export interface PadLike {
  connected: boolean;
  mapping: string;
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

const DEADZONE = 0.14;
const TRIGGER = 0.04;
/** Fine control near the centre, full lock at the rim. */
export function stick(v: number): number {
  const size = Math.min(1, (Math.abs(v) - DEADZONE) / (0.96 - DEADZONE));
  return size <= 0 ? 0 : Math.sign(v) * size ** 1.45;
}

// Positions in the W3C "standard" layout, named by the Xbox and PlayStation legends.
const A = 0,
  B = 1,
  Y = 3,
  LB = 4,
  RB = 5,
  LT = 6,
  RT = 7,
  VIEW = 8,
  MENU = 9,
  RS = 11,
  UP = 12,
  DOWN = 13,
  LEFT = 14,
  RIGHT = 15;

export type PadAction = "confirm" | "pause" | "restart" | "camera" | "previous" | "next";
const presses: [number, PadAction][] = [
  [A, "confirm"],
  [MENU, "pause"],
  [VIEW, "restart"],
  [Y, "camera"],
  [UP, "previous"],
  [DOWN, "next"],
];

export interface PadFrame {
  input: JoyrideInput;
  rear: boolean;
  glance: number;
  /** The driver has touched something, so prompts can name the right buttons. */
  used: boolean;
  /** Buttons that went down since the last read. */
  pressed: PadAction[];
}

/** Held state is per device read, so a press is reported once however often it is polled. */
export function padReader() {
  const held = new Set<number>();
  let looking = false,
    first = true,
    swallowed = false;
  return {
    /** The press that started the run is not also a request for nitrous. */
    swallow() {
      swallowed = true;
    },
    reset() {
      held.clear();
      looking = false;
      first = true;
    },
    read(pad: PadLike): PadFrame {
      const value = (i: number) => pad.buttons[i]?.value ?? 0;
      const down = (i: number) => pad.buttons[i]?.pressed ?? false;
      const pedal = (i: number) => (value(i) > TRIGGER ? value(i) : 0);
      const pressed: PadAction[] = [];
      for (const [button, action] of presses) {
        if (!down(button)) held.delete(button);
        else if (!held.has(button)) {
          held.add(button);
          // A button already down when the pad appears was not meant for this screen.
          if (!first) pressed.push(action);
        }
      }
      first = false;
      if (!down(A)) swallowed = false;
      const pad4 = Number(down(RIGHT)) - Number(down(LEFT));
      const steer = pad4 || stick(pad.axes[0] ?? 0);
      const right = pad.axes[2] ?? 0;
      // Release the stick before its click and it may still be off centre.
      // Consume the entire gesture, so looking right can't fire a side ram.
      if (down(RS)) looking = true;
      else if (Math.abs(right) < DEADZONE) looking = false;
      const input = {
        throttle: pedal(RT),
        brake: pedal(LT),
        steer,
        boost: (down(A) && !swallowed) || down(RB),
        handbrake: down(B),
        ram: !looking && Math.abs(right) >= 0.63 ? Math.sign(right) : 0,
      };
      return {
        input,
        rear: down(LB),
        glance: down(RS) ? stick(right) : 0,
        used:
          steer !== 0 ||
          input.ram !== 0 ||
          input.throttle > 0 ||
          input.brake > 0 ||
          pad.buttons.some((b) => b.pressed),
        pressed,
      };
    },
  };
}

/** The strongest pedal and the firmest hand win, so nobody has to choose a device. */
export function combine(a: JoyrideInput, b: JoyrideInput): JoyrideInput {
  return {
    throttle: Math.max(Number(a.throttle), Number(b.throttle)),
    brake: Math.max(Number(a.brake), Number(b.brake)),
    steer: Math.abs(b.steer) > Math.abs(a.steer) ? b.steer : a.steer,
    boost: a.boost || b.boost,
    handbrake: a.handbrake || b.handbrake,
    ram: a.ram || b.ram || 0,
  };
}

export function activePad(): Gamepad | null {
  // Blocked by a permissions policy in some embeds.
  try {
    for (const pad of navigator.getGamepads?.() ?? [])
      if (pad?.connected && pad.mapping === "standard") return pad;
  } catch {
    /* play on with the keyboard */
  }
  return null;
}

export function rumble(pad: Gamepad | null, strong: number, weak: number, ms: number): void {
  void pad?.vibrationActuator
    ?.playEffect("dual-rumble", {
      duration: ms,
      strongMagnitude: Math.min(1, strong),
      weakMagnitude: Math.min(1, weak),
    })
    .catch(() => {});
}

/** Hubs in the airframe's local +Z-forward coordinates. Shaft speeds in
 * radians per second. The passing frequency is shared by art and audio. */
export const MAIN_ROTOR = { hub: [0, 2.05, -0.25], speed: 41, blades: 3 } as const;
export const TAIL_ROTOR = { hub: [-0.27, 1.02, -6.05], speed: 199, blades: 2 } as const;
export const bladeRate = (rotor: typeof MAIN_ROTOR | typeof TAIL_ROTOR) =>
  (rotor.speed * rotor.blades) / (2 * Math.PI);

import type { Dent, Vec, Wreck } from "./model";

// Small sheet creases between structural nodes. This fine detail never
// changes the collision shape, which is fitted to the physical chassis.
export function loadPanel(d: Dent, severity: number) {
  d.speed = Math.min(10, (d.speed ?? 0) + 10 * severity);
}

export function flexPanels(w: Wreck, stock: Vec, dt: number) {
  if (!w.dents.length) return;
  for (const d of w.dents) {
    const x = Math.abs(d.x / stock.x),
      y = Math.abs(d.y / stock.y),
      z = Math.abs(d.z / stock.z);
    const axis = z >= Math.max(x, y) ? "z" : x >= y ? "x" : "y";
    // Shorter crush zones along the doors and roof. Semi-implicit Euler,
    // stepped on the same 120 Hz clock as the chassis, including after rest.
    const stiffness = axis === "z" ? 1150 : 1800;
    const limit = axis === "z" ? 0.48 : 0.29;
    let depth = d.depth ?? 0,
      speed = d.speed ?? 0,
      set = d.set ?? 0;
    speed -= dt * (stiffness * (depth - set) + 19 * speed);
    depth += dt * speed;
    if (depth >= limit || depth <= 0) speed = 0;
    depth = Math.max(0, Math.min(limit, depth));
    // Steel yields beyond 55 mm. The elastic part can spring back.
    set = Math.max(set, depth - 0.055);
    d.set = set;
    d.speed = speed;
    d.depth = depth;
  }
}

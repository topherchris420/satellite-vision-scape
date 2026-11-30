import type { CityLife } from "./CityLife";
import { PICKUPS, PLACES } from "./streets";

export type BlipKind =
  | "police"
  | "officer"
  | "health"
  | "armour"
  | "cash"
  | "ammo"
  | "clinic"
  | "precinct"
  | "respray"
  | "rounds"
  | "shop";
export type Blip = { x: number; z: number; kind: BlipKind; label: string };
export const EDGE_BLIPS: ReadonlySet<BlipKind> = new Set(["clinic", "precinct", "respray", "rounds", "shop"]);

/** What the street puts on the radar: police, pickups and the places worth knowing. */
export function streetBlips(life: CityLife | null): Blip[] {
  if (!life?.ambient) return [];
  const out: Blip[] = [
    { ...PLACES.clinic, kind: "clinic", label: "Harbor Clinic" },
    { ...PLACES.precinct, kind: "precinct", label: "Pier 9 Precinct" },
    { ...PLACES.respray, kind: "respray", label: "Quick Coat Respray" },
    { ...PLACES.shop, kind: "shop", label: "Harbor Outfitters" },
  ];
  if (life.roundsVan && !life.rounds) {
    const v = life.roundsVan.physics;
    out.push({ x: v.x, z: v.z, kind: "rounds", label: "Morning Rounds van" });
  }
  for (const k of PICKUPS) if (life.available(k.id)) out.push({ x: k.x, z: k.z, kind: k.kind, label: k.kind });
  for (const c of life.police?.cruisers ?? [])
    if (c.active) out.push({ x: c.vehicle.physics.x, z: c.vehicle.physics.z, kind: "police", label: "Police cruiser" });
  for (const o of life.police?.live ?? [])
    if (o.alive && o.hostile) out.push({ x: o.x, z: o.z, kind: "officer", label: "Police officer" });
  return out;
}


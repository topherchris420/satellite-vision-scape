import type { CityStoryLayer } from "../campaign/CityStoryLayer";
import { LAB, SHELTER } from "../world/buildCityWorld";
import type { CityLife } from "./CityLife";
import { PICKUPS, PLACES } from "./streets";
import { CONTACTS } from "./CityMissions";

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
  | "shop"
  | "contact"
  | "target"
  | "raider";
export type Blip = { x: number; z: number; kind: BlipKind; label: string; letter?: string; color?: string };
export const EDGE_BLIPS: ReadonlySet<BlipKind> = new Set(["clinic", "precinct", "respray", "rounds", "shop", "contact", "target", "raider"]);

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
  const jobs = life.missions;
  if (jobs?.free)
    for (const m of jobs.available()) {
      const c = CONTACTS[m.strand];
      out.push({ x: c.x, z: c.z, kind: "contact", label: `${c.name}: ${m.title}`, letter: c.letter, color: c.color });
    }
  const target = jobs?.active?.target;
  if (target) out.push({ x: target.vehicle.physics.x, z: target.vehicle.physics.z, kind: "target", label: "Job target" });
  for (const r of jobs?.raiders ?? []) out.push({ x: r.vehicle.physics.x, z: r.vehicle.physics.z, kind: "raider", label: "Contractors" });
  for (const c of life.police?.cruisers ?? [])
    if (c.active) out.push({ x: c.vehicle.physics.x, z: c.vehicle.physics.z, kind: "police", label: "Police cruiser" });
  for (const o of life.police?.live ?? [])
    if (o.alive && o.hostile) out.push({ x: o.x, z: o.z, kind: "officer", label: "Police officer" });
  return out;
}


/** Where Daily Bread wants Christopher next (or the Morning Rounds drop). */
export function storyDestination(m: CityStoryLayer): { x: number; z: number } | null {
  const street = m.life.objective;
  if (street) return street;
  if (m.phase === "tail") return m.van.physics;
  if (m.phase === "board") return m.wagon.physics;
  if (m.phase === "interview") return SHELTER;
  return m.phase === "free" ? null : LAB;
}


/** District time: the morning moves on three seconds to the minute. */
export function cityClock(seconds: number, start = 6 * 60 + 42) {
  const minutes = (start + Math.floor(seconds / 3)) % 1440;
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, "0")).join(":");
}


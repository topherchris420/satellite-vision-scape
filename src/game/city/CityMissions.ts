import { GameplayState } from "../core/GameState";
import { FLEET_SPECS, TRANSPORT_HAULER, type FleetKind } from "../freeroam/fleet";
import { RoadNetwork } from "../freeroam/Roads";
import { AiDriver } from "../freeroam/Traffic";
import type { InteractableProvider } from "../interaction/InteractionManager";
import type { Vehicle } from "../vehicles/Vehicle";
import type { VehicleVariant } from "../vehicles/VehicleSpec";
import { AVENUE, RAMPS } from "../world/buildCityWorld";
import type { CityLife } from "./CityLife";
import { AVENUE_LANES, CURB, LANE, streetRoute, type Pt } from "./streets";

/**
 * San Fierro's street jobs: contacts who wait at a marked spot, offer a job
 * when Christopher walks up, and pay when it is done. Each contact's jobs
 * unlock one after another.
 *
 * A job is a list of stages: get in a vehicle, drive somewhere (often against
 * the clock), wait to be loaded, collect things, run checkpoints, tail a car,
 * chase one down, race one, lose the police or frame a photograph. The rules
 * are the street's own (traffic, police, damage), and like the rest of the
 * street nothing here reads the clock or `Math.random`.
 *
 * Fiction: the contacts and their troubles belong to this city's story of
 * R.A.I.N. and CERTAIN, not to any real place or person.
 */

/** A car someone else drives in a job: a cab to tail, a van to stop, a rival to beat. */
export interface AiSpec {
  callsign: string;
  kind: FleetKind | "hauler";
  variant: Omit<VehicleVariant, "callsign">;
  /** The route, starting where it waits. */
  route: Pt[];
  cruise: number;
  /** It waits at the kerb until Christopher pulls up this close at the wheel. */
  waitFor?: number;
  /** Structural health to start with (a cut-and-shut folds early). */
  health?: number;
}

/** A car that comes after the one Christopher is protecting, from behind it on its road. */
export interface RaiderSpec {
  callsign: string;
  kind: FleetKind | "hauler";
  variant: Omit<VehicleVariant, "callsign">;
  /** Seconds into the escort before it shows up. */
  after: number;
  cruise: number;
}

export type Stage =
  /** Get in the job's vehicle, or with `any`, in any car at all. */
  | { kind: "enter"; text: string; any?: boolean }
  /** `clean`: arriving counts only once the police have lost interest. */
  | { kind: "goto"; text: string; at: Pt | "target"; radius: number; drive?: "job" | "any"; stop?: boolean; time?: number; clean?: boolean }
  | { kind: "hold"; text: string; seconds: number }
  /** `ram`: only a car going at least this fast (m/s) knocks an item down; `stars`: the first one is reported. */
  | { kind: "collect"; text: string; items: Pt[]; time: number; ram?: number; look?: "part" | "mast"; stars?: number }
  | { kind: "checkpoints"; text: string; points: Pt[]; time: number; radius: number }
  | { kind: "tail"; text: string; target: AiSpec; min: number; max: number }
  | { kind: "chase"; text: string; target: AiSpec; disableAt: number }
  | { kind: "race"; text: string; target: AiSpec; finish: Pt; radius: number; place: string }
  /** Wreck a car before it gets where it is going. */
  | { kind: "wreck"; text: string; target: AiSpec; lost: string }
  /** Stay with a car to the end of its route while raiders try to force it off the road. */
  | { kind: "escort"; text: string; target: AiSpec; raiders: RaiderSpec[]; max: number; disableAt: number; lost: string }
  /** Stay inside a ring for a while (in a car, with `drive`). */
  | { kind: "guard"; text: string; at: Pt; radius: number; seconds: number; drive?: "any" }
  /** Keep the job's car above a speed (m/s) for a while; slower than that for `grace` seconds fails. */
  | { kind: "speed"; text: string; speed: number; seconds: number; grace: number; lost: string }
  /** Land a jump off a kicker ramp (`ramp`: that one only) at least this far. */
  | { kind: "stunt"; text: string; distance: number; ramp?: number; time?: number }
  | { kind: "escape"; text: string; stars: number }
  /** Raise the wanted level and carry straight on (somebody called it in). */
  | { kind: "alert"; text: string; stars: number }
  | { kind: "photo"; text: string; at: Pt; range: number };

export type Strand = "mora" | "rex" | "rain" | "nico" | "dot" | "juno" | "tomas" | "lena";

export interface MissionDef {
  id: string;
  title: string;
  strand: Strand;
  giver: { name: string; x: number; z: number };
  /** The job before this one in the contact's line. */
  requires?: string;
  pay: number;
  intro: string;
  outro: string;
  /** The job's vehicle: spawned for it, or one of the street's own (the bakery van, a precinct car). */
  vehicle?:
    | { spawn: { kind: FleetKind | "hauler"; variant: Omit<VehicleVariant, "callsign">; callsign: string; x: number; z: number; yaw: number } }
    | { use: "rounds-van" | "lot-cruiser" | "current" };
  /** Below this health the job's vehicle fails it (crates smashed, a witness unsafe). */
  minHealth?: { value: number; reason: string };
  stages: Stage[];
}

export const CONTACTS: Record<Strand, { name: string; letter: string; x: number; z: number; color: string }> = {
  mora: { name: "E. Mora", letter: "M", x: -12.2, z: 231, color: "#f08a4b" },
  rex: { name: "Rex", letter: "R", x: 63.4, z: 57, color: "#b07cff" },
  rain: { name: "Ines Calder", letter: "I", x: -12.3, z: 7.8, color: "#40d9ca" },
  nico: { name: "Nico Vale", letter: "N", x: 12.6, z: 33, color: "#ffcf5a" },
  // Outside Okafor Recovery, beside Mission Auto Parts on Market Avenue.
  dot: { name: "Dot Okafor", letter: "D", x: -81.6, z: -113, color: "#ff5fa8" },
  // Outside the Harbor Lights Cinema, downtown.
  juno: { name: "Juno Park", letter: "J", x: 12.6, z: 262, color: "#5b8cff" },
  // The Bay Cabs rank outside the Ferry Row Hostel on Bayview Avenue.
  tomas: { name: "Tomas Reyes", letter: "T", x: 63.4, z: 160, color: "#a8e05f" },
  // The dockers' picket outside Seaward Freight.
  lena: { name: "Lena Brandt", letter: "L", x: 63.4, z: -41, color: "#ff6f5e" },
};

const giver = (s: Strand) => ({ name: CONTACTS[s].name, x: CONTACTS[s].x, z: CONTACTS[s].z });
const BAY = AVENUE_LANES.bayview;
const MKT = AVENUE_LANES.market;
/** Kerbs: northbound kerbs (east side, −X) and southbound kerbs of each avenue. */
const KERB = {
  harborNorth: -CURB,
  harborSouth: CURB,
  bayviewNorth: AVENUE.bayview - 7.7,
  bayviewSouth: AVENUE.bayview + 7.7,
  marketNorth: AVENUE.market - 7.7,
  marketSouth: AVENUE.market + 7.7,
};
const LAB_KERB = { x: KERB.harborNorth, z: 4 };
/** The Pier 14 gate: Bayview's junction with the 22 m south edge road. */
const PIER_GATE = { x: AVENUE.bayview, z: -163 };

export const MISSIONS: MissionDef[] = [
  {
    id: "cold-chain",
    title: "Cold Chain",
    strand: "mora",
    giver: giver("mora"),
    pay: 400,
    intro:
      "The walk-in freezer died overnight. Cold Store 9 is holding our stock, but it won't keep in a warm truck for long. Take the reefer truck down to Market Avenue and bring it back before it thaws. And go easy: the crates are glass jars.",
    outro: "Still frozen, every jar in one piece. That's a week of meals saved.",
    vehicle: {
      spawn: {
        kind: "hauler",
        variant: { paint: "#e9eef0", canvas: "#2f6fa0", rear: "hardtop", roof: "bare", stripe: "#2f6fa0" },
        callsign: "MORA-1",
        x: KERB.harborNorth,
        z: 204,
        yaw: 0,
      },
    },
    minHealth: { value: 70, reason: "The crates are smashed." },
    stages: [
      { kind: "enter", text: "Get in Mora's reefer truck." },
      {
        kind: "goto",
        text: "Drive to Cold Store 9 on Market Avenue.",
        at: { x: KERB.marketSouth, z: -73 },
        radius: 5,
        drive: "job",
        stop: true,
        time: 65,
      },
      { kind: "hold", text: "Hold still while they load the crates.", seconds: 5 },
      {
        kind: "goto",
        text: "Get the stock back to Harbor Table before it thaws.",
        at: { x: KERB.harborNorth, z: 216 },
        radius: 5,
        drive: "job",
        stop: true,
        time: 65,
      },
    ],
  },
  {
    id: "lunch-rush",
    title: "Lunch Rush",
    strand: "mora",
    giver: giver("mora"),
    requires: "cold-chain",
    pay: 500,
    intro:
      "Five lunch orders for the downtown offices, all due at noon. Any car will do. Hit every stop in order, and don't let the soup go cold.",
    outro: "Every tray hot. Lunch is on me, any day you like.",
    stages: [
      {
        kind: "checkpoints",
        text: "Deliver the lunches downtown, in order.",
        points: [
          { x: KERB.harborNorth, z: 268 },
          { x: KERB.harborSouth, z: 268 },
          { x: KERB.harborNorth, z: 345 },
          { x: KERB.harborSouth, z: 377 },
          { x: KERB.marketSouth, z: 304 },
        ],
        time: 70,
        radius: 5,
      },
    ],
  },
  {
    id: "antenna-run",
    title: "Antenna Run",
    strand: "rex",
    giver: giver("rex"),
    pay: 350,
    intro:
      "CERTAIN's contractors pulled my transmitter apart and dumped the pieces round the docks. Four parts. Get them before the scrap crews do, and I'm back on the air tonight.",
    outro: "That's the whole rig. Tune in at nine.",
    stages: [
      {
        kind: "collect",
        text: "Find the four transmitter parts around the docks.",
        items: [
          { x: 91.25, z: 36.5 },
          { x: 106, z: -60 },
          { x: 106, z: 230 },
          { x: 53.5, z: 186.5 },
        ],
        time: 150,
      },
    ],
  },
  {
    id: "static",
    title: "Static",
    strand: "rex",
    giver: giver("rex"),
    requires: "antenna-run",
    pay: 600,
    intro:
      "There's a black van parked up the avenue with a jammer in the back, and it's drowning my signal. Take my car. When it runs, stop it: ram it, shoot the tyres, whatever it takes. Then pull the jammer out.",
    outro: "Dead air for them, clear air for us.",
    vehicle: {
      spawn: {
        kind: "scout",
        variant: { paint: "#6b3fa0", canvas: "#2a1f33", rear: "open", roof: "open" },
        callsign: "REX-1",
        // Clear of the car parked at the kerb outside Bayview Hall.
        x: KERB.bayviewNorth,
        z: 71,
        yaw: 0,
      },
    },
    stages: [
      { kind: "enter", text: "Get in Rex's car." },
      {
        kind: "chase",
        text: "Stop the jamming van before it gets away.",
        target: {
          callsign: "NOISE-1",
          kind: "hauler",
          variant: { paint: "#17181a", canvas: "#0d0d0f", rear: "hardtop", roof: "bare" },
          route: [
            { x: BAY.north, z: 92 },
            { x: BAY.north, z: 314 },
            { x: 66, z: 320 },
            { x: 58, z: 322 },
            { x: -58, z: 322 },
            { x: -66, z: 320 },
            { x: MKT.south, z: 314 },
            { x: MKT.south, z: -78 },
            { x: KERB.marketSouth, z: -86 },
          ],
          cruise: 13.5,
        },
        disableAt: 30,
      },
      { kind: "goto", text: "Pull the jammer out of the van.", at: "target", radius: 3 },
    ],
  },
  {
    id: "false-positive",
    title: "False Positive",
    strand: "rain",
    giver: giver("rain"),
    pay: 450,
    intro:
      "CERTAIN has flagged a cab as a courier for stolen goods. Follow it, not too close and not too far, and when it stops, get a photograph of whatever changes hands. Evidence, not a hunch.",
    outro: "A box of fan belts and a signed delivery note. CERTAIN saw a pattern in a timetable.",
    stages: [
      {
        kind: "tail",
        text: "Follow the cab. Keep 12–55 m back.",
        target: {
          callsign: "CAB-7",
          kind: "scout",
          variant: { paint: "#e8c22c", canvas: "#2b2b2b", rear: "hardtop", roof: "bare", stripe: "#1d1d1d" },
          route: [
            { x: LANE.south, z: 72 },
            { x: LANE.south, z: -12 },
            { x: 0, z: -21 },
            { x: -12, z: -24 },
            { x: -60, z: -24 },
            { x: -66, z: -28 },
            { x: MKT.south, z: -36 },
            { x: MKT.south, z: -100 },
            { x: KERB.marketSouth, z: -108 },
          ],
          cruise: 9,
        },
        min: 12,
        max: 55,
      },
      { kind: "photo", text: "On foot, frame the handover on the sidewalk.", at: { x: -61.8, z: -109 }, range: 14 },
    ],
  },
  {
    id: "clean-getaway",
    title: "Clean Getaway",
    strand: "rain",
    giver: giver("rain"),
    requires: "false-positive",
    pay: 700,
    intro:
      "Pier 9 Precinct is holding the audit log that shows CERTAIN's error rate. A friend inside has left it in a cruiser in the lot. Take the car, lose whoever follows, and bring the log here.",
    outro: "Thirteen percent false matches, in their own log. That's the story.",
    vehicle: { use: "lot-cruiser" },
    stages: [
      { kind: "enter", text: "Take the cruiser from the precinct lot." },
      { kind: "escape", text: "Lose the police.", stars: 3 },
      { kind: "goto", text: "Bring the cruiser to the lab.", at: LAB_KERB, radius: 6, drive: "job", stop: true },
    ],
  },
  {
    id: "the-witness",
    title: "The Witness",
    strand: "rain",
    giver: giver("rain"),
    requires: "clean-getaway",
    pay: 800,
    intro:
      "Marisol saw CERTAIN's contractors swap a camera feed. She's waiting at the Market Motel, and they know it. Pick her up and get her to the lab. Don't let them stop the car.",
    outro: "Marisol: Thank you. They'll hear the rest from me, on the record.",
    vehicle: { use: "current" },
    minHealth: { value: 25, reason: "The car is wrecked. Marisol isn't safe in it." },
    stages: [
      {
        kind: "goto",
        text: "Drive to the Market Motel.",
        at: { x: KERB.marketSouth, z: 111.5 },
        radius: 5,
        drive: "any",
        stop: true,
      },
      { kind: "hold", text: "Wait while Marisol gets in.", seconds: 3 },
      { kind: "alert", text: "They called it in: the police are coming. Get her to the lab.", stars: 2 },
      { kind: "goto", text: "Get Marisol to the lab.", at: LAB_KERB, radius: 6, drive: "job", stop: true, time: 110 },
    ],
  },
  {
    id: "flour-run",
    title: "Flour Run",
    strand: "nico",
    giver: giver("nico"),
    pay: 400,
    intro:
      "The flour mill on Bayview sells out by seven, and Mill Street Bakery's van is already rolling. Take our second van and beat them there, or there's no bread tomorrow.",
    outro: "First in line. Tomorrow's loaves are safe.",
    vehicle: { use: "rounds-van" },
    stages: [
      { kind: "enter", text: "Get in Dawn Bread's van." },
      {
        kind: "race",
        text: "Beat the rival van to the flour mill on Bayview Avenue.",
        target: {
          callsign: "MILL-2",
          kind: "hauler",
          variant: { paint: "#7a8f4a", canvas: "#4b5a2c", rear: "canopy", roof: "bare" },
          route: [
            { x: LANE.south, z: 36 },
            { x: LANE.south, z: -12 },
            { x: 9, z: -21 },
            { x: 15, z: -23 },
            { x: 60, z: -23 },
            { x: 66, z: -18 },
            { x: BAY.north, z: -8 },
            { x: BAY.north, z: 104 },
            { x: KERB.bayviewNorth, z: 111.5 },
          ],
          cruise: 10,
        },
        finish: { x: KERB.bayviewNorth, z: 111.5 },
        radius: 6,
        place: "the mill",
      },
    ],
  },
  {
    id: "blind-spots",
    title: "Blind Spots",
    strand: "rex",
    giver: giver("rex"),
    requires: "static",
    pay: 650,
    intro:
      "CERTAIN put up five sensor masts along the docks to log everyone who comes and goes from my studio. Get a car and flatten every one of them. Somebody will call it in after the first, so don't hang about.",
    outro: "Five masts down. Let them log the seagulls.",
    stages: [
      { kind: "enter", text: "Get a car.", any: true },
      {
        kind: "collect",
        text: "Ram the five sensor masts along the docks.",
        items: [
          { x: KERB.bayviewSouth, z: 20 },
          { x: 106, z: 95 },
          { x: KERB.bayviewSouth, z: 150 },
          { x: 106, z: 200 },
          { x: KERB.bayviewSouth, z: -110 },
        ],
        time: 120,
        ram: 7,
        look: "mast",
        stars: 1,
      },
    ],
  },
  {
    id: "repo-job",
    title: "Repo Job",
    strand: "dot",
    giver: giver("dot"),
    pay: 450,
    intro:
      "Grey runabout, parked outside Hillcrest Flats. The owner hasn't made a payment since spring. Bring it to my yard here on Market Avenue without a scratch, and don't lead the police to my door.",
    outro: "Not a dent on it. That's a clean repo.",
    vehicle: {
      spawn: {
        kind: "scout",
        variant: { paint: "#8d949c", canvas: "#2b2b2b", rear: "hardtop", roof: "bare" },
        callsign: "REPO-4",
        x: KERB.marketNorth,
        z: 163,
        yaw: 0,
      },
    },
    minHealth: { value: 80, reason: "Too many dents. Dot can't sell it now." },
    stages: [
      { kind: "enter", text: "Take the grey runabout outside Hillcrest Flats." },
      { kind: "alert", text: "The owner saw you take it and called the police.", stars: 1 },
      {
        kind: "goto",
        text: "Lose the police, then bring it to Okafor Recovery.",
        at: { x: KERB.marketNorth, z: -121 },
        radius: 5,
        drive: "job",
        stop: true,
        clean: true,
      },
    ],
  },
  {
    id: "scrap-value",
    title: "Scrap Value",
    strand: "dot",
    giver: giver("dot"),
    requires: "repo-job",
    pay: 600,
    intro:
      "A dealer on Bayview welded two wrecks together and is selling the result as new. It will fold in a crash. It's leaving for the auction on Pacific Street the moment you show up. Take my tow truck and make sure nobody ever buys it.",
    outro: "Scrap metal. Exactly what it always was.",
    vehicle: {
      spawn: {
        kind: "hauler",
        variant: { paint: "#f2c230", canvas: "#232323", rear: "canopy", roof: "bare", stripe: "#232323" },
        callsign: "TOW-1",
        x: KERB.marketNorth,
        z: -121,
        yaw: 0,
      },
    },
    stages: [
      { kind: "enter", text: "Get in Dot's tow truck." },
      {
        kind: "wreck",
        text: "Wreck the cut-and-shut before it reaches the auction.",
        target: {
          callsign: "SHAM-1",
          kind: "scout",
          variant: { paint: "#c9c1b4", canvas: "#3a3530", rear: "hardtop", roof: "bare", stripe: "#8a2f2a" },
          route: [
            { x: BAY.north, z: -100 },
            { x: BAY.north, z: 314 },
            { x: 66, z: 320 },
            { x: 58, z: 322 },
            { x: 24, z: 322 },
          ],
          cruise: 11,
          waitFor: 80,
          health: 60,
        },
        lost: "It reached the auction, and somebody bought it.",
      },
    ],
  },
  {
    id: "stunt-double",
    title: "Stunt Double",
    strand: "juno",
    giver: giver("juno"),
    pay: 400,
    intro:
      "My stunt driver quit an hour before the shot. You can drive, can't you? Take the hero car, hit any of the city's kicker ramps flat out and give me eighteen metres of air. The cameras will find you.",
    outro: "Print it. That's the trailer shot.",
    vehicle: {
      spawn: {
        kind: "scout",
        variant: { paint: "#c8312b", canvas: "#1b1b1b", rear: "hardtop", roof: "bare", stripe: "#f4f1ea" },
        callsign: "HERO-1",
        x: KERB.harborSouth,
        z: 272,
        yaw: Math.PI,
      },
    },
    stages: [
      { kind: "enter", text: "Get in the hero car." },
      { kind: "stunt", text: "Jump any ramp for at least 18 m.", distance: 18, time: 150 },
    ],
  },
  {
    id: "chase-scene",
    title: "Chase Scene",
    strand: "juno",
    giver: giver("juno"),
    requires: "stunt-double",
    pay: 550,
    intro:
      "Today is the chase. The camera truck needs you flat out: keep the hero car above 50 km/h for thirty seconds. Drop below it for more than three and we go again. Harbor Avenue is long and straight. Use it.",
    outro: "Thirty seconds of pure speed. The editor is going to cry.",
    vehicle: {
      spawn: {
        kind: "scout",
        variant: { paint: "#c8312b", canvas: "#1b1b1b", rear: "hardtop", roof: "bare", stripe: "#f4f1ea" },
        callsign: "HERO-1",
        x: KERB.harborSouth,
        z: 272,
        yaw: Math.PI,
      },
    },
    stages: [
      { kind: "enter", text: "Get in the hero car." },
      { kind: "speed", text: "Keep above 50 km/h for 30 seconds.", speed: 50 / 3.6, seconds: 30, grace: 3, lost: "Too slow. The shot is ruined." },
    ],
  },
  {
    id: "big-finish",
    title: "The Big Finish",
    strand: "juno",
    giver: giver("juno"),
    requires: "chase-scene",
    pay: 900,
    intro:
      "Last shot, and the permit fell through. The police are on their way, so we roll anyway. Jump the Market Avenue ramp, twenty metres, with them on your tail. Then lose them, and the film is in the can.",
    outro: "That's a wrap. Your name goes in the credits, spelled right.",
    vehicle: {
      spawn: {
        kind: "scout",
        variant: { paint: "#c8312b", canvas: "#1b1b1b", rear: "hardtop", roof: "bare", stripe: "#f4f1ea" },
        callsign: "HERO-1",
        x: KERB.harborSouth,
        z: 272,
        yaw: Math.PI,
      },
    },
    stages: [
      { kind: "enter", text: "Get in the hero car." },
      { kind: "alert", text: "The police are coming. Roll camera!", stars: 2 },
      { kind: "stunt", text: "Jump the Market Avenue ramp for at least 20 m.", distance: 20, ramp: 3, time: 120 },
      { kind: "escape", text: "Lose the police.", stars: 2 },
    ],
  },
  {
    id: "fare-game",
    title: "Fare Game",
    strand: "tomas",
    giver: giver("tomas"),
    pay: 450,
    intro:
      "Bay Cabs is two drivers short tonight. Take cab nine and run three fares for me. Pick them up, get them there on time, and don't wreck my cab. Nobody tips a wreck.",
    outro: "Three fares, three tips. Want a regular shift?",
    vehicle: {
      spawn: {
        kind: "scout",
        variant: { paint: "#f0b429", canvas: "#1d1d1d", rear: "hardtop", roof: "bare", stripe: "#1d1d1d" },
        callsign: "CAB-9",
        x: KERB.bayviewNorth,
        z: 168,
        yaw: 0,
      },
    },
    minHealth: { value: 40, reason: "The cab is a wreck. The passenger walked." },
    stages: [
      { kind: "enter", text: "Get in cab nine." },
      { kind: "goto", text: "Fare 1 of 3: pick up outside Bayside Fish Co.", at: { x: KERB.bayviewSouth, z: 112 }, radius: 5, drive: "job", stop: true },
      { kind: "hold", text: "Let the passenger in.", seconds: 1.5 },
      { kind: "goto", text: "Fare 1 of 3: to the Union Hotel, downtown.", at: { x: KERB.harborNorth, z: 345 }, radius: 6, drive: "job", stop: true, time: 55 },
      { kind: "goto", text: "Fare 2 of 3: pick up outside the Grand Arcade.", at: { x: KERB.harborSouth, z: 377 }, radius: 5, drive: "job", stop: true },
      { kind: "hold", text: "Let the passenger in.", seconds: 1.5 },
      { kind: "goto", text: "Fare 2 of 3: to the Market Motel.", at: { x: KERB.marketSouth, z: 111.5 }, radius: 6, drive: "job", stop: true, time: 60 },
      { kind: "goto", text: "Fare 3 of 3: pick up outside Market Laundry.", at: { x: KERB.marketNorth, z: 10 }, radius: 5, drive: "job", stop: true },
      { kind: "hold", text: "Let the passenger in.", seconds: 1.5 },
      { kind: "goto", text: "Fare 3 of 3: to Pier 14 Stores, by the docks.", at: { x: KERB.bayviewSouth, z: -145 }, radius: 6, drive: "job", stop: true, time: 60 },
    ],
  },
  {
    id: "rival-rank",
    title: "Rival Rank",
    strand: "tomas",
    giver: giver("tomas"),
    requires: "fare-game",
    pay: 550,
    intro:
      "A Rapid Cars driver keeps stealing our fares at the cinema rank. There's a big pick-up outside the Harbor Lights Cinema any minute now. Get there in cab nine before he does. You know the streets better than he does.",
    outro: "The rank is ours again. Rapid Cars can queue like everybody else.",
    vehicle: {
      spawn: {
        kind: "scout",
        variant: { paint: "#f0b429", canvas: "#1d1d1d", rear: "hardtop", roof: "bare", stripe: "#1d1d1d" },
        callsign: "CAB-9",
        x: KERB.bayviewNorth,
        z: 168,
        yaw: 0,
      },
    },
    stages: [
      { kind: "enter", text: "Get in cab nine." },
      {
        kind: "race",
        text: "Beat the Rapid Cars driver to the Harbor Lights Cinema.",
        target: {
          callsign: "RAPID-3",
          kind: "scout",
          variant: { paint: "#2f7fd8", canvas: "#1a1a1a", rear: "hardtop", roof: "bare", stripe: "#f4f1ea" },
          route: [
            { x: BAY.north, z: 150 },
            { x: BAY.north, z: 314 },
            { x: 66, z: 320 },
            { x: 58, z: 322 },
            { x: 12, z: 322 },
            { x: LANE.south, z: 314 },
            { x: LANE.south, z: 278 },
            { x: KERB.harborSouth, z: 268 },
          ],
          cruise: 14,
        },
        finish: { x: KERB.harborSouth, z: 268 },
        radius: 6,
        place: "the cinema",
      },
    ],
  },
  {
    id: "convoy",
    title: "Convoy",
    strand: "lena",
    giver: giver("lena"),
    pay: 650,
    intro:
      "The strike fund is going to the committee at the Union Hotel in the dockers' old truck: cash for three hundred families. CERTAIN's contractors want it stopped, and they'll try to run it off the road. Get a car, ride with it, and stop anyone who comes for it.",
    outro: "Every envelope delivered. The docks stay out until the deal is fair.",
    stages: [
      { kind: "enter", text: "Get a car.", any: true },
      {
        kind: "escort",
        text: "Stay with the strike fund truck and keep the contractors off it.",
        target: {
          callsign: "UNION-1",
          kind: "hauler",
          variant: { paint: "#2d5a3a", canvas: "#c9b98a", rear: "canopy", roof: "bare", stripe: "#c9b98a" },
          route: [
            { x: BAY.north, z: -40 },
            { x: BAY.north, z: 314 },
            { x: 66, z: 320 },
            { x: 58, z: 322 },
            { x: -2, z: 322 },
            { x: LANE.north, z: 330 },
            { x: LANE.north, z: 340 },
            { x: KERB.harborNorth, z: 345 },
          ],
          cruise: 10,
          waitFor: 35,
        },
        raiders: [
          { callsign: "CTR-1", kind: "utility", variant: { paint: "#1f2328", canvas: "#111316", rear: "hardtop", roof: "bare" }, after: 9, cruise: 17 },
          { callsign: "CTR-2", kind: "utility", variant: { paint: "#1f2328", canvas: "#111316", rear: "hardtop", roof: "bare" }, after: 27, cruise: 17 },
        ],
        max: 70,
        disableAt: 50,
        lost: "They ran the truck off the road.",
      },
    ],
  },
  {
    id: "hold-the-gate",
    title: "Hold the Gate",
    strand: "lena",
    giver: giver("lena"),
    requires: "convoy",
    pay: 700,
    intro:
      "The contractors are bringing replacement crews in through the Pier 14 gate tonight, and the police are escorting them. Get a car, park across the gate and keep it shut for forty-five seconds while the picket forms up. Keep moving: if they get you out of the car, it's over.",
    outro: "The picket held. Not one crew got through.",
    stages: [
      { kind: "enter", text: "Get a car.", any: true },
      // The gate road: where Bayview meets the wide south edge road, room enough to keep circling.
      { kind: "goto", text: "Drive to the Pier 14 gate.", at: PIER_GATE, radius: 10, drive: "any" },
      { kind: "alert", text: "Here come the police with the crews. Hold the gate!", stars: 2 },
      { kind: "guard", text: "Hold the gate for 45 seconds. Keep moving inside the ring.", at: PIER_GATE, radius: 18, seconds: 45, drive: "any" },
      { kind: "escape", text: "The picket is up. Now lose the police.", stars: 2 },
    ],
  },
];

/** A job on the go. */
export interface ActiveMission {
  def: MissionDef;
  stage: number;
  /** Seconds left on this stage's clock, or null when it has none. */
  timeLeft: number | null;
  /** Stage progress: seconds held, seconds framed. */
  progress: number;
  collected: boolean[];
  checkpoint: number;
  vehicle: Vehicle | null;
  /** The job spawned `vehicle` (and takes it away again unless Christopher drives off in it). */
  spawned: boolean;
  target: { vehicle: Vehicle; driver: AiDriver; arrived: boolean; disabled: boolean; waiting: boolean; route: Pt[] } | null;
  /** Escort: the cars sent after the target, and how long the escort has run. */
  raiders: Raider[];
  escortTime: number;
  /** Escort: seconds a raider has spent alongside the target (it eases off when they are driven away). */
  pressure: number;
  /** Tail: seconds too far, seconds too close. Guard: seconds outside. Speed: seconds too slow. */
  lostFor: number;
  closeFor: number;
  /** Speed: the car has reached the speed once (the clock for being slow starts then). */
  started: boolean;
  /** Stunt: jumps already landed when the stage began, and the best try so far. */
  stuntBase: number;
  best: number;
}

/** A raider: a car sent after the one Christopher is escorting. */
export interface Raider {
  vehicle: Vehicle;
  driver: AiDriver;
  disabled: boolean;
  replanIn: number;
  /** Seconds it has sat wedged somewhere away from its quarry (it is put back on the road after a while). */
  stuckFor: number;
  /** Knocked back by a solid hit: seconds it brakes off before coming again. */
  reeling: number;
  lastHealth: number;
}

/** Seconds a raider may spend alongside an escorted car before it is forced off the road. */
export const ESCORT_PRESSURE = 8;
/** A hit that takes this much off a raider knocks it back for a moment. */
const RAIDER_KNOCK = { damage: 8, seconds: 1.5 } as const;
/** How close (m) a raider must be to an escorted car to count as forcing it. */
const RAIDER_REACH = 6.5;

const MISSION_PAID = (id: string) => `mission:${id}`;

/** How far along a route (in metres from its start) the point nearest (x, z) lies. */
export function alongRoute(route: Pt[], x: number, z: number): number {
  let bestD = Infinity,
    at = 0,
    run = 0;
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i],
      b = route[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const t = len > 0 ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (len * len))) : 0;
    const d = Math.hypot(a.x + (b.x - a.x) * t - x, a.z + (b.z - a.z) * t - z);
    if (d < bestD) {
      bestD = d;
      at = run + len * t;
    }
    run += len;
  }
  return at;
}

/** The route's corners between two distances along it: the way a raider follows its quarry round the streets. */
export function cornersBetween(route: Pt[], from: number, to: number): Pt[] {
  const out: Pt[] = [];
  let run = 0;
  for (let i = 1; i < route.length; i++) {
    run += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
    if (run > from + 1 && run < to - 1) out.push({ x: route[i].x, z: route[i].z });
  }
  return out;
}

/** The point `back` metres behind (x, z) along a route (carried on back past its start), and the heading there. */
function behindOnRoute(route: Pt[], x: number, z: number, back: number): { x: number; z: number; yaw: number } {
  let want = alongRoute(route, x, z) - back;
  if (want < 0) {
    // Behind the start: straight back along the first leg.
    const [a, b] = route;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: a.x + ((b.x - a.x) / len) * want, z: a.z + ((b.z - a.z) / len) * want, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i],
      b = route[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (want <= len || i === route.length - 2) {
      const t = len > 0 ? Math.min(1, want / len) : 0;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
    }
    want -= len;
  }
  return { x: route[0].x, z: route[0].z, yaw: 0 };
}

export class CityMissions {
  active: ActiveMission | null = null;
  /** An offer waiting for an answer (the game pauses while it is up). */
  dialog: { title: string; who: string; text: string; accept: () => void; decline: () => void } | null = null;
  private driverTime = 0;
  private readonly offDown: () => void;
  /** Wrecks a job left burning in the street: they go once Christopher is well away. */
  private readonly leftovers: Vehicle[] = [];

  constructor(private readonly life: CityLife) {
    life.game.interaction.providers.push(this.offer);
    this.offDown = life.events.on("playerDown", () => {
      if (this.active) this.fail("Christopher was out of action.");
    });
  }

  done(id: string): boolean {
    return this.life.wallet.paid.includes(MISSION_PAID(id));
  }

  /** The job each contact has waiting now (null when their line is finished or the street is busy). */
  available(): MissionDef[] {
    const out: MissionDef[] = [];
    for (const strand of Object.keys(CONTACTS) as Strand[]) {
      const next = MISSIONS.find((m) => m.strand === strand && !this.done(m.id) && (!m.requires || this.done(m.requires)));
      if (next) out.push(next);
    }
    return out;
  }

  get completed(): number {
    return MISSIONS.filter((m) => this.done(m.id)).length;
  }

  /** Can a job start now? Not during Morning Rounds, another job, a timed story objective, or while down. */
  get free(): boolean {
    return !this.active && !this.life.rounds && this.life.alive && !this.life.storyBusy();
  }

  get stage(): Stage | null {
    return this.active ? this.active.def.stages[this.active.stage] : null;
  }

  /** Where the job wants Christopher now, for the radar, the map and the beacon. */
  get destination(): Pt | null {
    const a = this.active,
      s = this.stage;
    if (!a || !s) return null;
    switch (s.kind) {
      case "enter":
      case "hold":
        return a.vehicle ? a.vehicle.physics : null;
      case "goto":
        return s.at === "target" ? (a.target?.vehicle.physics ?? null) : s.at;
      case "collect": {
        const p = this.life.playerPosition();
        let best: Pt | null = null;
        s.items.forEach((it, i) => {
          if (!a.collected[i] && (!best || Math.hypot(it.x - p.x, it.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z))) best = it;
        });
        return best;
      }
      case "checkpoints":
        return s.points[a.checkpoint] ?? null;
      case "tail":
      case "chase":
      case "wreck":
      case "escort":
        return a.target?.vehicle.physics ?? null;
      case "race":
        return s.finish;
      case "photo":
      case "guard":
        return s.at;
      case "stunt": {
        // The foot of the ramp to use, or of the nearest one.
        const p = this.life.playerPosition();
        const ramps = s.ramp === undefined ? RAMPS : [RAMPS[s.ramp]];
        let best: Pt = ramps[0];
        for (const r of ramps) if (Math.hypot(r.x - p.x, r.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z)) best = r;
        return { x: best.x, z: best.z };
      }
      case "speed":
      case "escape":
      case "alert":
        return null;
    }
  }

  /** Whether a stage wants a beacon on the ground at its destination. */
  get beacon(): Pt | null {
    const s = this.stage;
    if (!s) return null;
    if (s.kind === "goto" && s.at !== "target") return s.at;
    if (s.kind === "checkpoints") return this.destination;
    if (s.kind === "race") return s.finish;
    if (s.kind === "guard") return s.at;
    return null;
  }

  /** The escort's raiders still in the fight, for the radar and the arrows over them. */
  get raiders(): readonly Raider[] {
    return this.active?.raiders.filter((r) => !r.disabled) ?? [];
  }

  private readonly offer: InteractableProvider = (x, _y, z) => {
    if (!this.free || this.dialog) return null;
    // At the door of his own car, E gets in: a ring beside the kerb must not take the key.
    if (this.life.ownedInReach()) return null;
    for (const m of this.available()) {
      const d = Math.hypot(x - m.giver.x, z - m.giver.z);
      if (d > 2.4) continue;
      return {
        id: `mission:${m.id}`,
        label: `${m.giver.name}: ${m.title}`,
        distance: d,
        priority: true,
        act: () => this.offerJob(m),
      };
    }
    return null;
  };

  private offerJob(m: MissionDef): void {
    this.life.game.input.releaseAll();
    this.dialog = {
      title: m.title,
      who: m.giver.name,
      text: m.intro,
      accept: () => {
        this.dialog = null;
        this.start(m);
      },
      decline: () => {
        this.dialog = null;
      },
    };
  }

  /** Begin a job (from its contact's offer, or directly in tests). */
  start(m: MissionDef): boolean {
    if (!this.free) return false;
    const life = this.life;
    let vehicle: Vehicle | null = null;
    let spawned = false;
    if (m.vehicle && "spawn" in m.vehicle) {
      const sp = m.vehicle.spawn;
      life.traffic?.clearArea(sp.x, sp.z, 10);
      const spec = sp.kind === "hauler" ? TRANSPORT_HAULER : FLEET_SPECS[sp.kind];
      vehicle = life.game.vehicles.spawn(spec, { ...sp.variant, callsign: sp.callsign }, sp.x, sp.z, sp.yaw);
      life.game.vehicleController.applyParked(vehicle.controls);
      life.owned.add(vehicle);
      spawned = true;
    } else if (m.vehicle?.use === "rounds-van") vehicle = life.roundsVan;
    else if (m.vehicle?.use === "lot-cruiser") vehicle = life.parked.find((v) => v.id === "SFPD-L1") ?? null;
    if (vehicle) vehicle.health = Math.max(vehicle.health, 100);
    this.active = {
      def: m,
      stage: -1,
      timeLeft: null,
      progress: 0,
      collected: [],
      checkpoint: 0,
      vehicle,
      spawned,
      target: null,
      raiders: [],
      escortTime: 0,
      pressure: 0,
      lostFor: 0,
      closeFor: 0,
      started: false,
      stuntBase: 0,
      best: 0,
    };
    life.announce(m.title.toUpperCase(), m.giver.name, 2.6, "info");
    this.next();
    return true;
  }

  private next(): void {
    const a = this.active!;
    this.clearTarget();
    a.stage++;
    a.progress = 0;
    a.lostFor = a.closeFor = 0;
    const s = this.stage;
    if (!s) return this.pass();
    a.timeLeft = "time" in s && s.time ? s.time : null;
    if (s.kind === "collect") a.collected = s.items.map(() => false);
    if (s.kind === "checkpoints") a.checkpoint = 0;
    if (s.kind === "tail" || s.kind === "chase" || s.kind === "race" || s.kind === "wreck" || s.kind === "escort")
      this.spawnTarget(s.target, s.kind === "tail" || s.kind === "escort" || !!s.target.waitFor);
    if (s.kind === "escort") a.escortTime = a.pressure = 0;
    if (s.kind === "speed") a.started = false;
    if (s.kind === "stunt") {
      a.stuntBase = this.life.stunts;
      a.best = 0;
    }
    if (s.kind === "escape" || s.kind === "alert") this.life.alert(s.stars);
    this.life.tell(s.text, 4);
    if (s.kind === "alert") this.next();
  }

  private spawnCar(callsign: string, kind: FleetKind | "hauler", variant: Omit<VehicleVariant, "callsign">, x: number, z: number, yaw: number): Vehicle {
    const life = this.life;
    life.traffic?.clearArea(x, z, 14);
    const spec = kind === "hauler" ? TRANSPORT_HAULER : FLEET_SPECS[kind];
    const vehicle = life.game.vehicles.spawn(spec, { ...variant, callsign }, x, z, yaw);
    // Nobody else gets to drive it, but it can be rammed and shot like any car.
    life.locked.add(vehicle);
    life.addQuarry(vehicle);
    return vehicle;
  }

  private spawnTarget(t: AiSpec, waitForPlayer: boolean): void {
    const a = this.active!;
    const [start, second] = t.route;
    const vehicle = this.spawnCar(t.callsign, t.kind, t.variant, start.x, start.z, Math.atan2(second.x - start.x, second.z - start.z));
    if (t.health !== undefined) vehicle.health = t.health;
    const roads = new RoadNetwork(t.route.map((p) => [p.x, p.z] as [number, number]), []);
    const driver = new AiDriver(vehicle, roads, t.cruise);
    const end = t.route[t.route.length - 1];
    driver.pursue(end.x, end.z, 1);
    driver.waypoints = t.route.slice(1).map((p) => ({ ...p }));
    if (!waitForPlayer) {
      vehicle.autonomous = true;
      vehicle.physics.wake();
    } else this.life.game.vehicleController.applyParked(vehicle.controls);
    a.target = { vehicle, driver, arrived: false, disabled: false, waiting: waitForPlayer, route: t.route };
  }

  /** A raider pulls onto the escorted car's road, well behind it, and comes after it. */
  private spawnRaider(r: RaiderSpec): void {
    const a = this.active!;
    const t = a.target!;
    const p = t.vehicle.physics;
    const at = behindOnRoute(t.route, p.x, p.z, 85);
    const vehicle = this.spawnCar(r.callsign, r.kind, r.variant, at.x, at.z, at.yaw);
    const driver = new AiDriver(vehicle, new RoadNetwork([[at.x, at.z], [p.x, p.z]], []), r.cruise);
    vehicle.autonomous = true;
    vehicle.physics.wake();
    a.raiders.push({ vehicle, driver, disabled: false, replanIn: 0, stuckFor: 0, reeling: 0, lastHealth: vehicle.health });
    this.life.tell("Contractors coming up behind the truck. Stop them!", 3);
  }

  private release(v: Vehicle): void {
    this.life.locked.delete(v);
    this.life.forgetQuarry(v);
    this.life.game.vehicles.despawn(v);
  }

  private clearTarget(keep = false): void {
    const a = this.active;
    if (!a) return;
    for (const r of a.raiders) this.release(r.vehicle);
    a.raiders = [];
    if (!a.target) return;
    const s = a.def.stages[a.stage + 1];
    // A chased van stays put for "pull the jammer out", a tailed cab for the photograph.
    if (keep || (s && ((s.kind === "goto" && s.at === "target") || s.kind === "photo"))) return;
    this.release(a.target.vehicle);
    a.target = null;
  }

  private get driving(): Vehicle | null {
    return this.life.game.interaction.state === GameplayState.Driving ? this.life.game.interaction.driven : null;
  }

  fixedStep(dt: number): void {
    const life = this.life;
    const pos = life.playerPosition();
    for (let i = this.leftovers.length - 1; i >= 0; i--) {
      const v = this.leftovers[i];
      if (Math.hypot(v.physics.x - pos.x, v.physics.z - pos.z) > 150 && v !== life.game.interaction.vehicle) {
        this.leftovers.splice(i, 1);
        this.release(v);
      }
    }
    const a = this.active;
    if (!a) return;
    const s = this.stage!;
    const car = this.driving;
    if (a.timeLeft !== null) {
      a.timeLeft -= dt;
      if (a.timeLeft <= 0) return this.fail(s.kind === "checkpoints" ? "Out of time: the food went cold." : "Out of time.");
    }
    if (a.vehicle && a.def.minHealth && a.vehicle.health < a.def.minHealth.value) return this.fail(a.def.minHealth.reason);
    if (a.vehicle?.wrecked) return this.fail("The vehicle is wrecked.");
    this.driveTarget(dt);
    switch (s.kind) {
      case "enter":
        if (s.any) {
          if (car) this.next();
        } else if (a.vehicle && car === a.vehicle) this.next();
        else if (!a.vehicle && car) {
          a.vehicle = car;
          this.next();
        }
        return;
      case "goto": {
        const at = s.at === "target" ? a.target?.vehicle.physics : s.at;
        if (!at) return;
        const vehicleOk = !s.drive || (s.drive === "any" ? !!car : car === a.vehicle);
        const slow = !s.stop || (car ? car.physics.speed < 2.5 : true);
        const clean = !s.clean || life.stars === 0;
        if (Math.hypot(pos.x - at.x, pos.z - at.z) < s.radius && vehicleOk && slow && clean) {
          if (s.drive === "any" && car && a.def.vehicle && "use" in a.def.vehicle && a.def.vehicle.use === "current") a.vehicle = car;
          this.next();
        }
        return;
      }
      case "hold": {
        const ok = a.vehicle ? car === a.vehicle && a.vehicle.physics.speed < 1 : true;
        a.progress = ok ? a.progress + dt : Math.max(0, a.progress - dt);
        if (a.progress >= s.seconds) this.next();
        return;
      }
      case "collect": {
        const reach = car ? 3.2 : 1.6;
        // Masts only go down to a car hitting them hard enough.
        if (s.ram !== undefined && (!car || car.physics.speed < s.ram)) return;
        s.items.forEach((it, i) => {
          if (!a.collected[i] && Math.hypot(pos.x - it.x, pos.z - it.z) < reach) {
            const first = !a.collected.some(Boolean);
            a.collected[i] = true;
            if (s.ram !== undefined && car) car.damage(4);
            if (first && s.stars) life.alert(s.stars);
            life.events.emit("collected", { t: life.elapsed, id: `${a.def.id}:${i}`, total: a.collected.filter(Boolean).length });
          }
        });
        if (a.collected.every(Boolean)) this.next();
        return;
      }
      case "checkpoints": {
        const p = s.points[a.checkpoint];
        if (Math.hypot(pos.x - p.x, pos.z - p.z) < s.radius) {
          a.checkpoint++;
          life.events.emit("stage", { t: life.elapsed, challenge: a.def.id, index: a.checkpoint, id: "checkpoint", total: s.points.length });
          if (a.checkpoint >= s.points.length) this.next();
        }
        return;
      }
      case "tail": {
        const t = a.target!;
        const gap = Math.hypot(pos.x - t.vehicle.physics.x, pos.z - t.vehicle.physics.z);
        if (t.waiting) {
          // The cab pulls away once Christopher is close behind, at the wheel.
          if (car && gap < s.max) {
            t.waiting = false;
            t.vehicle.autonomous = true;
            t.vehicle.physics.wake();
          }
          return;
        }
        a.lostFor = gap > s.max ? a.lostFor + dt : 0;
        a.closeFor = gap < s.min && !t.arrived ? a.closeFor + dt : 0;
        if (a.lostFor > 8) return this.fail("You lost the cab.");
        if (a.closeFor > 4) return this.fail("The driver spotted you.");
        if (t.arrived && gap < s.max + 10) this.next();
        return;
      }
      case "chase": {
        const t = a.target!;
        if (t.vehicle.health <= s.disableAt) {
          t.disabled = true;
          t.driver.hold();
          t.vehicle.autonomous = false;
          this.next();
        } else if (t.arrived) this.fail("The van got away.");
        return;
      }
      case "race": {
        const t = a.target!;
        if (t.waiting) return this.wakeTarget(t, car, pos, s.target.waitFor ?? 0);
        const mine = car && (!a.vehicle || car === a.vehicle);
        if (mine && Math.hypot(pos.x - s.finish.x, pos.z - s.finish.z) < s.radius) this.next();
        else if (t.arrived) this.fail(`The rival got to ${s.place} first.`);
        return;
      }
      case "wreck": {
        const t = a.target!;
        if (t.waiting) return this.wakeTarget(t, car, pos, s.target.waitFor ?? 0);
        if (t.vehicle.wrecked) {
          // Leave it burning where it stopped; it goes when Christopher is long gone.
          t.driver.hold();
          t.vehicle.autonomous = false;
          life.locked.delete(t.vehicle);
          this.leftovers.push(t.vehicle);
          a.target = null;
          life.tell("It's burning. Get clear!", 3);
          this.next();
        } else if (t.arrived) this.fail(s.lost);
        return;
      }
      case "escort":
        return this.escort(s, a, car, pos, dt);
      case "guard": {
        const inside = Math.hypot(pos.x - s.at.x, pos.z - s.at.z) < s.radius && (!s.drive || !!car);
        if (inside) {
          a.progress += dt;
          a.lostFor = 0;
        } else {
          a.lostFor += dt;
          if (a.lostFor > 8) return this.fail("You left your post.");
        }
        if (a.progress >= s.seconds) this.next();
        return;
      }
      case "speed": {
        const v = car && (!a.vehicle || car === a.vehicle) ? car.physics.speed : 0;
        if (v >= s.speed) {
          a.started = true;
          a.progress += dt;
          a.lostFor = 0;
        } else if (a.started) {
          a.lostFor += dt;
          if (a.lostFor > s.grace) return this.fail(s.lost);
        }
        if (a.progress >= s.seconds) this.next();
        return;
      }
      case "stunt": {
        if (life.stunts === a.stuntBase) return;
        a.stuntBase = life.stunts;
        const j = life.lastStunt;
        if (!j) return;
        if (a.vehicle && j.vehicle !== a.vehicle) return;
        if (s.ramp !== undefined && j.ramp !== s.ramp) {
          life.tell("Wrong ramp. The cameras are at the marked one.", 3);
          return;
        }
        if (j.distance >= s.distance) return this.next();
        a.best = Math.max(a.best, j.distance);
        life.tell(`${Math.round(j.distance)} m. The shot needs ${s.distance} m. Go again.`, 3);
        return;
      }
      case "escape":
        if (life.stars === 0) this.next();
        return;
      case "photo": {
        const g = life.game;
        const onFoot = g.interaction.state === GameplayState.OnFoot;
        const dx = s.at.x - g.player.position.x,
          dz = s.at.z - g.player.position.z;
        const d = Math.hypot(dx, dz);
        const facing = d > 0.5 ? (Math.sin(g.camera.yaw) * dx + Math.cos(g.camera.yaw) * dz) / d : 0;
        const framed = onFoot && d < s.range && facing > 0.95;
        a.progress = framed ? a.progress + dt : 0;
        if (a.progress >= 2) this.next();
        return;
      }
    }
  }

  /** The other car in a job drives its route at the AI rate, and parks at the end. */
  /** A target waiting at the kerb pulls away once Christopher is this close, at the wheel. */
  private wakeTarget(t: NonNullable<ActiveMission["target"]>, car: Vehicle | null, pos: Pt, within: number): void {
    if (!car || Math.hypot(pos.x - t.vehicle.physics.x, pos.z - t.vehicle.physics.z) >= within) return;
    t.waiting = false;
    t.vehicle.autonomous = true;
    t.vehicle.physics.wake();
  }

  /** Escort: the target drives its route; raiders come on cue; Christopher keeps up and drives them off. */
  private escort(s: Extract<Stage, { kind: "escort" }>, a: ActiveMission, car: Vehicle | null, pos: Pt, dt: number): void {
    const t = a.target!;
    const tp = t.vehicle.physics;
    const gap = Math.hypot(pos.x - tp.x, pos.z - tp.z);
    if (t.waiting) return this.wakeTarget(t, car, pos, s.target.waitFor ?? s.max);
    if (t.vehicle.wrecked) return this.fail("The truck is wrecked.");
    a.escortTime += dt;
    for (const r of s.raiders) if (a.escortTime >= r.after && !t.arrived && !a.raiders.some((x) => x.vehicle.id === r.callsign)) this.spawnRaider(r);
    let forcing = false;
    for (const r of a.raiders) {
      if (r.disabled) continue;
      if (r.vehicle.health <= s.disableAt) {
        r.disabled = true;
        r.driver.hold();
        r.vehicle.autonomous = false;
        this.life.tell(a.raiders.every((x) => x.disabled) ? "That's the last of them, for now." : "One down.", 2.5);
        continue;
      }
      const rp = r.vehicle.physics;
      if (Math.hypot(rp.x - tp.x, rp.z - tp.z) < RAIDER_REACH) forcing = true;
    }
    a.pressure = forcing ? a.pressure + dt : Math.max(0, a.pressure - dt * 0.5);
    if (a.pressure >= ESCORT_PRESSURE) return this.fail(s.lost);
    a.lostFor = gap > s.max ? a.lostFor + dt : 0;
    if (a.lostFor > 8) return this.fail("You left the truck on its own.");
    if (t.arrived) this.next();
  }

  /** The other cars in a job drive at the AI rate: the target along its route (parking at the end), raiders after it. */
  private driveTarget(dt: number): void {
    const a = this.active;
    const t = a?.target;
    if (!a || !t) return;
    const moving = !t.arrived && !t.disabled && !t.waiting;
    const raiding = a.raiders.some((r) => !r.disabled);
    if (!moving && !raiding) return;
    this.driverTime += dt;
    if (this.driverTime < 1 / 30) return;
    const step = this.driverTime;
    this.driverTime = 0;
    const world = this.life.driverWorld;
    world.walker = this.driving ? null : this.life.game.player.position;
    const p = t.vehicle.physics;
    // Raiders mind people and walls, and drive straight through the traffic into their quarry.
    const raiderWorld = raiding ? { ...world, vehicles: [] } : world;
    if (moving) {
      t.driver.update(step, world);
      // At its stop (or shoved past it after getting there): parked once it has stopped rolling.
      if (t.driver.mode === "hold" || Math.hypot(p.x - t.driver.targetX, p.z - t.driver.targetZ) < 5) {
        t.driver.hold();
        if (p.speed < 0.6) {
          t.arrived = true;
          t.vehicle.autonomous = false;
        }
      }
    }
    for (const r of a.raiders) {
      if (r.disabled) continue;
      const rp = r.vehicle.physics;
      // A solid hit knocks it off its line: it brakes, and the quarry gets away for a moment.
      if (r.lastHealth - r.vehicle.health >= RAIDER_KNOCK.damage) r.reeling = RAIDER_KNOCK.seconds;
      r.lastHealth = r.vehicle.health;
      if (r.reeling > 0) {
        r.reeling -= step;
        r.driver.hold();
        r.replanIn = 0;
        continue;
      }
      // Wedged against a corner, well short of the quarry: it comes back up the road behind it.
      r.stuckFor = rp.speed < 0.6 && Math.hypot(rp.x - p.x, rp.z - p.z) > 12 ? r.stuckFor + step : 0;
      if (r.stuckFor > 4) {
        const at = behindOnRoute(t.route, p.x, p.z, 70);
        this.life.traffic?.clearArea(at.x, at.z, 10);
        r.vehicle.place(at.x, at.z, at.yaw);
        r.vehicle.physics.wake();
        r.driver.reset();
        r.stuckFor = 0;
        r.replanIn = 0;
      }
      r.replanIn -= step;
      if (r.replanIn <= 0) {
        r.replanIn = 0.5;
        const fx = Math.sin(rp.yaw),
          fz = Math.cos(rp.yaw);
        // Anything but the quarry close in front (a car queued behind it, say): pull out and pass on the left.
        const blocked = this.life.game.vehicles.vehicles.some((v) => {
          if (v === r.vehicle || v === t.vehicle) return false;
          const dx = v.physics.x - rp.x,
            dz = v.physics.z - rp.z;
          const along = dx * fx + dz * fz;
          return along > 0 && along < 14 && Math.abs(dx * fz - dz * fx) < 2.4;
        });
        if (blocked) {
          r.replanIn = 0.25;
          const aim = { x: rp.x + fx * 14 + fz * 4, z: rp.z + fz * 14 - fx * 4 };
          r.driver.pursue(aim.x, aim.z, 0);
          r.driver.waypoints = [aim];
        } else {
          // Up the quarry's own road, round its corners, and into it where it is going to be.
          const aim = { x: p.x + p.vx * 2.5, z: p.z + p.vz * 2.5 };
          r.driver.pursue(aim.x, aim.z, 0);
          const corners = cornersBetween(t.route, alongRoute(t.route, rp.x, rp.z), alongRoute(t.route, p.x, p.z));
          r.driver.waypoints = corners.length ? [...corners, aim] : streetRoute({ x: rp.x, z: rp.z }, aim);
        }
        r.driver.waypointIndex = 0;
      }
      r.driver.update(step, raiderWorld);
    }
  }

  /** The progress word for the HUD: a count, a gap, a meter. */
  get detail(): string {
    const a = this.active,
      s = this.stage;
    if (!a || !s) return "";
    const pos = this.life.playerPosition();
    switch (s.kind) {
      case "collect":
        return `${a.collected.filter(Boolean).length} of ${s.items.length} found`;
      case "checkpoints":
        return `Stop ${Math.min(a.checkpoint + 1, s.points.length)} of ${s.points.length}`;
      case "tail": {
        const t = a.target!;
        const gap = Math.round(Math.hypot(pos.x - t.vehicle.physics.x, pos.z - t.vehicle.physics.z));
        return t.waiting ? `Get a car and pull up within ${s.max} m · ${gap} m away` : `${gap} m to the cab`;
      }
      case "chase":
        return `Van ${Math.max(0, Math.round(((a.target!.vehicle.health - s.disableAt) / (100 - s.disableAt)) * 100))}% intact`;
      case "race": {
        const t = a.target!;
        if (t.waiting) return `Pull up within ${s.target.waitFor} m to start`;
        const them = Math.round(Math.hypot(t.vehicle.physics.x - s.finish.x, t.vehicle.physics.z - s.finish.z));
        const you = Math.round(Math.hypot(pos.x - s.finish.x, pos.z - s.finish.z));
        return `You ${you} m · rival ${them} m from ${s.place}`;
      }
      case "wreck": {
        const t = a.target!;
        const gap = Math.round(Math.hypot(pos.x - t.vehicle.physics.x, pos.z - t.vehicle.physics.z));
        if (t.waiting) return `It leaves when you get within ${s.target.waitFor} m · ${gap} m away`;
        return `Target ${Math.max(0, Math.round((t.vehicle.health / (s.target.health ?? 100)) * 100))}% intact · ${gap} m away`;
      }
      case "escort": {
        const t = a.target!;
        const gap = Math.round(Math.hypot(pos.x - t.vehicle.physics.x, pos.z - t.vehicle.physics.z));
        if (t.waiting) return `Pull up beside the truck · ${gap} m away`;
        const chasing = a.raiders.filter((r) => !r.disabled).length;
        const forced = Math.round((a.pressure / ESCORT_PRESSURE) * 100);
        return `${gap} m to the truck${chasing ? ` · ${chasing} after it` : ""}${forced > 0 ? ` · forced off ${forced}%` : ""}`;
      }
      case "guard": {
        const outside = a.lostFor > 0;
        return `${Math.floor(a.progress)} of ${s.seconds} s${outside ? " · get back inside the ring!" : ""}`;
      }
      case "speed": {
        const v = this.driving ? Math.round(this.driving.physics.speed * 3.6) : 0;
        const need = Math.round(s.speed * 3.6);
        return a.started ? `${v} km/h · ${Math.floor(a.progress)} of ${s.seconds} s` : `${v} km/h · reach ${need} km/h to start`;
      }
      case "stunt":
        return a.best > 0 ? `Best ${Math.round(a.best)} of ${s.distance} m` : `${s.distance} m needed`;
      case "hold":
        return `${Math.min(100, Math.round((a.progress / s.seconds) * 100))}%`;
      case "photo":
        return a.progress > 0 ? "Hold steady…" : `${Math.round(Math.hypot(pos.x - s.at.x, pos.z - s.at.z))} m away`;
      case "escape":
        return `${this.life.stars} ★`;
      case "goto":
        return s.clean && this.life.stars > 0 ? "Lose the police first" : "";
      default:
        return "";
    }
  }

  private pass(): void {
    const a = this.active!;
    const life = this.life;
    this.finish();
    if (life.payOnce(MISSION_PAID(a.def.id), a.def.pay, "MISSION COMPLETE", a.def.title)) {
      life.tell(`${a.def.giver.name}: ${a.def.outro}`, 6);
      life.events.emit("stage", { t: life.elapsed, challenge: a.def.id, index: 99, id: "complete", total: 0 });
    }
  }

  private fail(reason: string): void {
    const a = this.active;
    if (!a) return;
    this.finish();
    this.life.announce("MISSION FAILED", reason, 4, "bad");
  }

  /** Tidy up after a job: its cars go unless Christopher is driving one. */
  private finish(): void {
    const a = this.active;
    if (!a) return;
    this.active = null;
    for (const r of a.raiders) this.release(r.vehicle);
    if (a.target) this.release(a.target.vehicle);
    if (a.spawned && a.vehicle && a.vehicle !== this.life.game.interaction.vehicle) {
      this.life.owned.delete(a.vehicle);
      this.life.game.vehicles.despawn(a.vehicle);
    }
  }

  /** Abandon a job without paying (a mission retry, the street going away). */
  cancel(): void {
    this.dialog = null;
    this.finish();
  }

  dispose(): void {
    this.cancel();
    for (const v of this.leftovers.splice(0)) this.release(v);
    this.offDown();
    const list = this.life.game.interaction.providers;
    const at = list.indexOf(this.offer);
    if (at >= 0) list.splice(at, 1);
  }
}

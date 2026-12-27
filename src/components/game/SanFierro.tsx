import { roadFinish, dressPavement } from "@/game/effects/RoadFinish";
import { VehicleVisual } from "@/game/vehicles/VehicleVisual";
import { VehicleMaterialLibrary } from "@/game/vehicles/VehicleMaterials";
import { UTILITY_4X4 } from "@/game/vehicles/VehicleSpec";
import { PROVING_HREF } from "@/lib/chapters";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { buildings, canMove, CAR, collectEvidence, evidence, freshCampaign, HQ, readCampaign, recordFirstImpression, saveCampaign, submitVerdict, VERDICTS, type Campaign } from "@/game/campaign/sanFierro";
import { CharacterAnimator, type AnimationParams } from "@/game/player/CharacterAnimator";
import { CharacterVisual } from "@/game/player/CharacterVisual";
import type { PlayerVisual } from "@/game/player/PlayerVisual";
import { CHAPTER_HREF, CITY_CAMPAIGN_HREF, DAILY_BREAD_HREF } from "@/lib/chapters";
import { ChapterSwitch } from "./ChapterSwitch";

type Point = { x: number; z: number };
const OPENING = "CERTAIN has flagged a family vehicle. R.A.I.N. needs independent evidence.";
const near = (a: Point, b: Point, radius = 3) => Math.hypot(a.x - b.x, a.z - b.z) < radius;
type Interaction = "hq" | "car" | (typeof evidence)[number]["id"] | null;
const movementKeys = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
/** Ines Calder, R.A.I.N.'s field lead, waits at HQ, turned toward where the player starts. */
const INES = { x: 1.8, z: -1.4, yaw: Math.atan2(-1.8, 1.4) };
const INES_AT = { x: HQ.x + INES.x, z: HQ.z + INES.z };
const STILL: Omit<AnimationParams, "speed"> = { grounded: true, airTime: 0, verticalVelocity: 0, turnRate: 0, seatWeight: 0, steer: 0, style: "technician" };

/**
 * The player is Christopher Woodyard in his own model (the mod's CHRISW, the
 * same figure the hidden case uses), fetched as its own chunk after the
 * district is up. The plain stand-in shows until it arrives, or for good if
 * it fails to load.
 */
function useChristopher(): PlayerVisual | null {
  const [chris, setChris] = useState<PlayerVisual | null>(null);
  useEffect(() => {
    let alive = true;
    let loaded: PlayerVisual | null = null;
    import("@/game/hidden/chris/loadChris")
      .then((m) => m.loadChris())
      .then((visual) => {
        if (alive) { loaded = visual; setChris(visual); } else visual.dispose();
      })
      .catch((e) => console.warn("San Fierro: Christopher's figure did not load; keeping the stand-in.", e));
    return () => { alive = false; loaded?.dispose(); };
  }, []);
  return chris;
}

function District({ keys, position, car, driving, onNear, campaign }: {
  keys: MutableRefObject<Set<string>>;
  position: MutableRefObject<Point>;
  car: MutableRefObject<Point>;
  driving: boolean;
  onNear: (id: Interaction) => void;
  campaign: Campaign;
}) {
  const avatar = useRef<THREE.Group>(null);
  const vehicle = useRef<THREE.Group>(null);
  const last = useRef<Interaction>(null);
  const cameraTarget = useRef(new THREE.Vector3());
  const chris = useChristopher();
  const street = useMemo(() => {
    const detail = roadFinish();
    const asphalt = dressPavement(new THREE.MeshStandardMaterial({ color: "#464249" }), detail);
    const library = new VehicleMaterialLibrary();
    const wagon = new VehicleVisual(UTILITY_4X4, {
      callsign: "SF-12", paint: "#913c30", canvas: "#422825", rear: "hardtop", roof: "bare",
    }, library, true);
    // Keep the original family car footprint and the campaign's movement envelope.
    wagon.root.scale.set(0.9, 0.83, 0.72);
    return { asphalt, detail, wagon, library };
  }, []);
  useEffect(() => () => {
    street.wagon.dispose();
    street.library.dispose();
    street.asphalt.dispose();
    street.detail.dispose();
  }, [street]);
  const ines = useMemo(() => {
    const v = new CharacterVisual({ variant: "technician", palette: "visitor" });
    v.root.name = "ines-calder";
    v.root.position.set(INES_AT.x, 0, INES_AT.z);
    v.root.rotation.y = INES.yaw;
    return v;
  }, []);
  useEffect(() => () => ines.dispose(), [ines]);
  // Development-only: lets the README capture script wait for the real figure.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __sanFierroPlayer?: string }).__sanFierroPlayer = chris ? "christopher" : "stand-in";
  }, [chris]);
  const animators = useRef({ chris: new CharacterAnimator(), ines: new CharacterAnimator() });
  const previous = useRef<Point>({ ...position.current });
  useFrame(({ camera }, dt) => {
    const k = keys.current;
    let x = Number(k.has("KeyD") || k.has("ArrowRight")) - Number(k.has("KeyA") || k.has("ArrowLeft"));
    let z = Number(k.has("KeyS") || k.has("ArrowDown")) - Number(k.has("KeyW") || k.has("ArrowUp"));
    const length = Math.hypot(x, z);
    if (length) {
      x /= length; z /= length;
      const p = position.current;
      const step = Math.min(dt, 0.05) * (driving ? 13 : 6);
      const radius = driving ? 1.5 : 0.65;
      if (canMove(p.x + x * step, p.z, radius)) p.x += x * step;
      if (canMove(p.x, p.z + z * step, radius)) p.z += z * step;
      if (avatar.current) avatar.current.rotation.y = Math.atan2(x, z);
      if (driving && vehicle.current) vehicle.current.rotation.y = Math.atan2(x, z);
    }
    const p = position.current;
    // Walk cycle from the distance actually covered (walls stop the feet too).
    const speed = dt > 0 ? Math.min(Math.hypot(p.x - previous.current.x, p.z - previous.current.z) / dt, 8) : 0;
    previous.current = { ...p };
    if (chris && !driving) chris.applyPose(animators.current.chris.update(dt, { ...STILL, speed }));
    ines.applyPose(animators.current.ines.update(dt, { ...STILL, speed: 0 }));
    if (driving) {
      const travel = Math.hypot(p.x - car.current.x, p.z - car.current.z);
      for (const wheel of street.wagon.wheels) wheel.spin.rotation.x += travel / (UTILITY_4X4.tyreRadius * street.wagon.root.scale.y);
      car.current = { ...p };
    }
    avatar.current?.position.set(p.x, 0, p.z);
    vehicle.current?.position.set(car.current.x, 0, car.current.z);
    cameraTarget.current.set(p.x, 13, p.z + 17);
    camera.position.lerp(cameraTarget.current, 1 - Math.exp(-dt * 8));
    camera.lookAt(p.x, 0.8, p.z - 3);
    const e = evidence.find((v) => !campaign.collected.includes(v.id) && near(p, v));
    const id: Interaction = driving ? "car" : e?.id ?? (near(p, HQ) || near(p, INES_AT, 2) ? "hq" : near(p, car.current) ? "car" : null);
    if (id !== last.current) { last.current = id; onNear(id); }
  });
  return <>
    <color attach="background" args={["#f3c69d"]} />
    <fog attach="fog" args={["#f3c69d", 55, 125]} />
    <hemisphereLight args={["#daedff", "#df9970", 1.5]} />
    <directionalLight castShadow color="#ffd399" position={[48, 45, -60]} intensity={3.1}
      shadow-camera-left={-72} shadow-camera-right={72} shadow-camera-top={72} shadow-camera-bottom={-72}
      shadow-camera-far={190} shadow-normalBias={0.06} shadow-mapSize={[1024, 1024]} />
    <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} material={street.asphalt}><planeGeometry args={[100, 100]} /></mesh>
    {buildings.map((b, i) => <group key={i} position={[b.x, 0, b.z]}>
      <mesh receiveShadow position={[0, 0.12, 0]}><boxGeometry args={[19, 0.24, 19]} /><meshStandardMaterial color="#9a9384" /></mesh>
      <mesh castShadow receiveShadow position={[0, b.h / 2, 0]}><boxGeometry args={[b.w, b.h, b.d]} /><meshStandardMaterial color={["#a78b73", "#c5b7a2", "#7e9297", "#b8a88f"][i % 4]} /></mesh>
      <mesh position={[0, b.h + 0.15, 0]}><boxGeometry args={[b.w + 0.35, 0.3, b.d + 0.35]} /><meshStandardMaterial color="#4c5052" /></mesh>
      {[-4, 0, 4].map((x) => <mesh key={x} position={[x, b.h * 0.65, b.d / 2 + 0.03]}><boxGeometry args={[2, 1.7, 0.08]} /><meshStandardMaterial color="#293e47" roughness={0.35} /></mesh>)}
    </group>)}
    {[-24, 0, 24].flatMap((v) => [-36, -18, 6, 18, 36].map((t) => <group key={v + ":" + t}>
      <mesh position={[v, 0.025, t]}><boxGeometry args={[0.16, 0.03, 3]} /><meshBasicMaterial color="#d5b76b" /></mesh>
      <mesh position={[t, 0.025, v]}><boxGeometry args={[3, 0.03, 0.16]} /><meshBasicMaterial color="#d5b76b" /></mesh>
    </group>))}
    <group position={[HQ.x, 0, HQ.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}><ringGeometry args={[2.2, 2.5, 32]} /><meshBasicMaterial color="#40d9ca" /></mesh>
      <mesh position={[0, 2.5, 0]}><octahedronGeometry args={[0.8]} /><meshBasicMaterial color="#40d9ca" /></mesh>
    </group>
    {evidence.filter((e) => !campaign.collected.includes(e.id)).map((e) => <group key={e.id} position={[e.x, 0, e.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}><ringGeometry args={[2, 2.3, 32]} /><meshBasicMaterial color="#ffbd55" /></mesh>
      <mesh position={[0, 2.3, 0]}><octahedronGeometry args={[0.7]} /><meshBasicMaterial color="#ffbd55" /></mesh>
    </group>)}
    <group ref={avatar} visible={!driving}>
      {chris ? <primitive object={chris.root} /> : <>
        <mesh position={[0, 1.05, 0]}><capsuleGeometry args={[0.35, 0.8, 4, 8]} /><meshStandardMaterial color="#23394d" /></mesh>
        <mesh position={[0, 1.8, 0]}><sphereGeometry args={[0.27, 12, 8]} /><meshStandardMaterial color="#865e43" /></mesh>
      </>}
    </group>
    <primitive object={ines.root} />
    <group ref={vehicle}>
      <primitive object={street.wagon.root} />
    </group>
  </>;
}

export function SanFierro() {
  const [campaign, setCampaign] = useState(readCampaign);
  const [interaction, setInteraction] = useState<Interaction>("hq");
  const [driving, setDriving] = useState(false);
  const [message, setMessage] = useState(OPENING);
  const [storageOK, setStorageOK] = useState(true);
  const keys = useRef(new Set<string>());
  const position = useRef<Point>({ ...HQ });
  const car = useRef<Point>({ ...CAR });
  function update(next: Campaign) {
    setCampaign(next);
    setStorageOK(saveCampaign(next));
  }
  function interact() {
    if (interaction === "car") {
      if (!driving && !canMove(car.current.x, car.current.z, 1.5)) return;
      if (!driving) position.current = { ...car.current };
      setDriving(!driving);
      setMessage(driving ? "On foot." : "Vehicle ready. Use the same movement controls.");
    } else if (interaction === "hq") {
      setMessage(campaign.collected.length === evidence.length ? "Review the three independent observations and submit a verdict." : "Ines: Visit the three amber markers. Do not confuse confidence with evidence.");
    } else if (interaction) {
      const item = evidence.find((e) => e.id === interaction);
      if (item && !campaign.collected.includes(item.id)) {
        update(collectEvidence(campaign, item.id));
        setMessage(item.detail);
      }
    }
  }
  function playAgain() {
    update(freshCampaign());
    position.current = { ...HQ };
    car.current = { ...CAR };
    setDriving(false);
    setMessage(OPENING);
  }
  const action = useRef(interact);
  // Development-only handle for the README capture script: place the player
  // without driving there in real time under software rendering.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __sanFierroCapture?: unknown };
    w.__sanFierroCapture = {
      teleport: (x: number, z: number) => { position.current = { x, z }; },
      interact: () => action.current(),
    };
    return () => { delete w.__sanFierroCapture; };
  }, []);
  useEffect(() => { action.current = interact; });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      if (movementKeys.includes(e.code)) { e.preventDefault(); keys.current.add(e.code); }
      if (e.code === "KeyE" && !e.repeat) action.current();
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.code);
    const clear = () => keys.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
    };
  }, []);
  const ready = campaign.collected.length === evidence.length;
  const first = campaign.firstImpression;
  const firstCard = first && evidence.find((item) => item.id === first.evidence);
  const lead = !campaign.verdict && campaign.collected.length === 1
    ? evidence.find((item) => item.id === campaign.collected[0]) : undefined;

  return <main className="relative h-[100dvh] overflow-hidden bg-[#1c292f] text-white">
    <Canvas shadows="basic" camera={{ position: [0, 13, 17], fov: 55 }} dpr={[1, 1.5]} fallback={<p className="p-6">WebGL is required. <a href={CHAPTER_HREF["pine-gap"]}>Return to Pine Gap.</a></p>}>
      <District keys={keys} position={position} car={car} driving={driving} campaign={campaign} onNear={setInteraction} />
    </Canvas>
    <section className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-2 p-3 sm:flex-row-reverse sm:justify-between sm:p-5">
      <ChapterSwitch current="san-fierro" className="pointer-events-auto" />
      <div className="max-w-[calc(100%-7rem)] rounded-lg bg-black/75 p-3 sm:max-w-md">
        <p className="text-[10px] uppercase tracking-widest text-teal-300">99.9% SURE · San Fierro prototype</p>
        <h1 className="text-lg font-bold">The CERTAIN case</h1>
        <a href={CITY_CAMPAIGN_HREF} className="pointer-events-auto mr-2 mt-1 inline-block rounded bg-amber-200 px-3 py-2 text-xs font-bold text-black">Play Christopher&apos;s San Fierro story</a>
        <a href={DAILY_BREAD_HREF} className="pointer-events-auto mt-1 inline-block rounded bg-teal-300 px-3 py-2 text-xs font-bold text-black">Play Daily Bread</a>
        <a href={PROVING_HREF} className="pointer-events-auto mr-2 mt-1 inline-block rounded bg-white px-3 py-2 text-xs font-bold text-black">Proving Ground · Bayview →</a>
        <p className="text-xs text-white/80" role="status">{message}</p>
        <p className="mt-2 text-xs text-amber-200">Evidence {campaign.collected.length}/3 · {campaign.verdict ? "Case closed" : ready ? "Return to HQ (teal)" : "Visit amber markers"}</p>
        {!storageOK && <p className="text-xs text-red-200">Browser storage unavailable; progress is temporary.</p>}
      </div>
    </section>
    <aside className="absolute right-3 top-14 rounded-lg bg-black/75 p-2 text-[10px] sm:top-20 sm:text-xs">
      <svg viewBox="-48 -48 96 96" className="h-20 w-20 sm:h-32 sm:w-32" aria-label="District map">
        <rect x="-48" y="-48" width="96" height="96" fill="#394147" />
        {buildings.map((b, i) => <rect key={i} x={b.x - 7.5} y={b.z - 7.5} width="15" height="15" fill="#92908a" />)}
        <circle cx="0" cy="0" r="3" fill="#40d9ca" />
        {evidence.filter((e) => !campaign.collected.includes(e.id)).map((e) => <circle key={e.id} cx={e.x} cy={e.z} r="3" fill="#ffbd55" />)}
      </svg>
      <p className="hidden sm:block">Teal: HQ · Amber: evidence</p>
    </aside>
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-end gap-2 p-3 sm:p-5">
      {(lead || campaign.verdict) && (
        <aside aria-label="Field notebook" className="pointer-events-auto max-h-[38dvh] w-full max-w-sm overflow-y-auto rounded-lg border border-teal-200/25 bg-[#111d22] p-3 text-xs">
          {campaign.verdict ? <>
            {first && firstCard && <>
            <p className="mb-1 font-bold text-teal-200">Before and after</p>
            <dl className="grid grid-cols-2 gap-2">
              <div><dt className="text-white/75">First impression</dt><dd className="font-bold capitalize">{first.verdict}</dd></div>
              <div><dt className="text-white/75">Filed verdict</dt><dd className="font-bold capitalize">{campaign.verdict}</dd></div>
            </dl>
            <details className="mt-2">
              <summary className="min-h-8 cursor-pointer py-2 font-semibold text-teal-200">What was on the record?</summary>
              <p className="mt-1 font-bold">What you knew first</p>
              <p>{firstCard.title}: {firstCard.detail}</p>
              <p className="mt-2 font-bold">What you hadn&apos;t seen yet</p>
              <ul className="space-y-1">{evidence.filter((item) => item.id !== first.evidence).map((item) => (
                <li key={item.id}>{item.title}: {item.detail}</li>
              ))}</ul>
              <p className="mt-2 italic">What did you assume before you saw these?</p>
            </details>
            </>}
            <details>
              <summary className="min-h-8 cursor-pointer py-2 font-semibold text-teal-200">Artist&apos;s note</summary>
              <p>In <a className="underline" href="https://projekt-gutenberg.org/authors/johann-wolfgang-von-goethe/books/dichtung-und-wahrheit-dritter-und-vierter-teil/chapter/13/" target="_blank" rel="noreferrer">Poetry and Truth, Book XX</a>, Goethe describes something he could only recognize through contradictions. Here the invitation is to notice when one account stops explaining everything you see.</p>
            </details>
          </> : (
            <details>
              <summary className="min-h-8 cursor-pointer py-2 font-semibold text-teal-200">First impression (optional)</summary>
              {lead && <p className="mb-2 text-white/85">{lead.title}: {lead.detail}</p>}
              <p>Based on this one observation, do you accept CERTAIN&apos;s claim that the vehicle is implicated?</p>
              <p className="mt-1 text-white/75">Keep exploring if you prefer. This note stays in this browser and does not affect your verdict.</p>
              <div role="status" className={first ? "mt-2 text-teal-200" : "sr-only"}>
                {first ? <>First impression noted: <span className="capitalize">{first.verdict}</span>.</> : null}
              </div>
              {!first && <div className="mt-2 flex flex-wrap gap-1">
                {VERDICTS.map((v) => <button key={v} className="min-h-11 rounded bg-white/15 px-3 capitalize" onClick={() => update(recordFirstImpression(campaign, v))}>{v}</button>)}
              </div>}
            </details>
          )}
        </aside>
      )}
      <section className="flex w-full items-end justify-between gap-3">

      <div className="pointer-events-auto grid grid-cols-3 gap-1 touch-none" aria-label="Movement controls">
        {(["", "KeyW", "", "KeyA", "KeyS", "KeyD"] as const).map((code, i) => code ? <button key={i} aria-label={{ KeyW: "Forward", KeyA: "Left", KeyS: "Back", KeyD: "Right" }[code]} className="h-12 w-12 rounded-lg bg-black/75 text-xl" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); keys.current.add(code); }} onPointerUp={() => keys.current.delete(code)} onPointerCancel={() => keys.current.delete(code)} onLostPointerCapture={() => keys.current.delete(code)}>{{ KeyW: "↑", KeyA: "←", KeyS: "↓", KeyD: "→" }[code]}</button> : <span key={i} />)}
      </div>
      <div className="pointer-events-auto max-w-[55%] rounded-lg bg-black/80 p-3 text-xs">
        {campaign.verdict ? <>
          <p className="font-bold text-teal-300">Case recorded: {campaign.verdict}</p>
          <p className="my-2">R.A.I.N. has retained your conclusion. Continue to Pine Gap, or reopen the case.</p>
          <div className="flex flex-wrap gap-1">
            <a href={CHAPTER_HREF["pine-gap"]} className="inline-block rounded bg-teal-300 px-3 py-2 font-bold text-black">Chapter II: Pine Gap</a>
            <button className="rounded bg-white/15 px-3 py-2" onClick={playAgain}>Play the case again</button>
          </div>
        </> : <>
          {ready && interaction === "hq" ? <><p className="mb-2">CERTAIN claims the vehicle is implicated. Does the evidence justify the claim?</p><div className="flex flex-wrap gap-1">{VERDICTS.map((v) => <button key={v} className="rounded bg-white/15 px-2 py-2 capitalize" onClick={() => { update(submitVerdict(campaign, v)); setMessage("R.A.I.N.: Your verdict is on the record."); }}>{v}</button>)}</div></> : <button disabled={!interaction} className="rounded bg-teal-300 px-4 py-3 font-bold text-black disabled:opacity-40" onClick={interact}>{interaction === "car" ? (driving ? "Exit vehicle" : "Enter vehicle") : interaction === "hq" ? "Speak to Ines" : interaction ? "Collect evidence" : "Approach marker"} (E)</button>}
        </>}
        <p className="mt-2 text-white/60">WASD / arrows · E interact · touch controls</p>
      </div>
      </section>
    </div>
  </main>;
}

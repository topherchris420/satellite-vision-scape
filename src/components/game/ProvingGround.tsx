import { useEffect, useReducer, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  CarFront,
  ChevronRight,
  CircleDashed,
  CirclePause,
  Construction,
  Flag,
  Gauge,
  MapPin,
  Mountain,
  Route,
  RotateCcw,
  Siren,
  Timer,
  TrafficCone,
  Volume2,
  VolumeX,
  Waypoints,
} from "lucide-react";
import { exercises, LAP, SECTIONS, type Mode } from "@/game/proving/Course";
import { VERSION } from "@/game/proving/Simulation";
import { Runtime, cameras } from "@/game/proving/Runtime";
import { CHAPTER_HREF } from "@/lib/chapters";
import "./proving.css";

const roads: Mode[] = ["coast", "pursuit", "traffic", "trial"];
const tests: Mode[] = ["wall", "offset", "jump", "pad", "breach"];
const icons = {
  coast: Route,
  pursuit: Siren,
  traffic: CarFront,
  trial: Timer,
  wall: Construction,
  offset: TrafficCone,
  jump: Mountain,
  pad: CircleDashed,
  breach: Waypoints,
};
const notes = {
  coast: "Explore the 3.87 km coast road",
  pursuit: "Evade two patrol cars",
  traffic: "Drive among six local vehicles",
  trial: "Set a time on the full loop",
  wall: "Full-width concrete impact",
  offset: "Left-side structural test",
  jump: "Speed bumps and a jump",
  pad: "Grip, steering and handbrake",
  breach: "Break through a light pole and rail",
};
const outline = SECTIONS.map((r) => [r.x, -r.z].join(",")).join(" ");

function Dispatch({ game }: { game: Runtime }) {
  const [facility, set] = useState(false);
  return (
    <section className="pg-menu">
      <a className="pg-back pg-label" href={CHAPTER_HREF["san-fierro"]}>
        <ArrowLeft size={15} /> San Fierro
      </a>
      <div className="pg-content">
        <div className="pg-label pg-kicker">
          <span className="pg-flash" /> Vers3Dynamics &nbsp; / &nbsp; Bayview
        </div>
        <h1>
          Proving
          <br />
          <em>Ground</em>
        </h1>
        <div className="pg-tabs">
          <button aria-pressed={!facility} onClick={() => set(false)}>
            Coast road
          </button>
          <button aria-pressed={facility} onClick={() => set(true)}>
            Crash tests
          </button>
        </div>
        <div className="pg-list">
          {(facility ? tests : roads).map((mode) => {
            const Icon = icons[mode];
            return (
              <button key={mode} onClick={() => game.start(mode)}>
                <Icon size={22} />
                <span>
                  <strong>{exercises[mode].name}</strong>
                  <small>{notes[mode]}</small>
                </span>
                <ChevronRight size={18} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="pg-stamp">
        <span className="pg-label">
          <MapPin size={14} /> San Fierro &nbsp; / &nbsp; North coast
        </span>
        <b>
          V3-07 <i /> 4×4
        </b>
      </div>
    </section>
  );
}
const tint = (n: number) => (n > 0.58 ? "#ff604b" : n > 0.12 ? "#ffc445" : "#75e2c7");
function Diagram({ game }: { game: Runtime }) {
  const d = game.run.player.body.damage;
  return (
    <svg
      width="48"
      height="82"
      viewBox="0 0 50 86"
      aria-label="Damage by body section, radiator and wheel"
    >
      <rect x="10" y="3" width="30" height="80" rx="10" fill="#192c35" stroke="#6e8692" />
      <path d="M11 23V11Q11 5 18 5H32Q39 5 39 11V23Z" fill={tint(d.front)} />
      <path d="M11 61V75Q11 81 18 81H32Q39 81 39 75V61Z" fill={tint(d.rear)} />
      <path d="M11 25L16 32V53L11 59Z" fill={tint(d.left)} />
      <path d="M39 25L34 32V53L39 59Z" fill={tint(d.right)} />
      <rect x="18" y="33" width="14" height="19" rx="2" fill="#405660" />
      <rect x="17" y="9" width="16" height="10" rx="2" stroke="#112235" fill={tint(d.cooling)} />
      {d.wheels.map((w, i) => (
        <rect
          key={i}
          x={i % 2 ? 42 : 1}
          y={i < 2 ? 12 : 56}
          width="7"
          height="17"
          rx="2"
          fill={tint(w)}
        />
      ))}
    </svg>
  );
}

function Panel({ game }: { game: Runtime }) {
  const a = game.run.player;
  const options = [
    ["manual", a.manual ? "Manual" : "Automatic"],
    ["tc", "Traction " + (a.tc ? "on" : "off")],
    ["abs", "ABS " + (a.abs ? "on" : "off")],
    ["units", game.mph ? "MPH" : "KM/H"],
    ["quality", game.quality + " detail"],
    ["mute", game.audio.isMuted ? "Sound off" : "Sound on"],
  ];
  return (
    <div className="pg-pause">
      <div>
        <div className="pg-label pg-kicker">Controls · {VERSION}</div>
        <h2>Paused</h2>
        <p>
          WASD or arrows to drive · Space to slide · E / F to exit or enter at rest · R to recover ·
          B for bullet time · C for cameras · I for structure · Drag to orbit, scroll to zoom.
        </p>
        <p>
          V switches gearbox · Page Up / Down shifts · T toggles traction · M mutes · Esc resumes.
        </p>
        <p>
          Damage goes from green to amber to red. The center front block shows cooling. A hard
          impact can spill fuel and start a fire.
        </p>
        <div className="pg-options">
          {options.map(([cmd, label]) => (
            <button key={cmd} onClick={() => game.command(cmd)}>
              {label}
            </button>
          ))}
        </div>
        <label>
          Volume
          <input
            type="range"
            min={0}
            max={100}
            defaultValue={game.volume}
            onChange={(e) => {
              game.volume = +e.target.value;
              game.audio.setVolume(+e.target.value / 100);
            }}
          />
        </label>
        <button className="pg-go" onClick={() => game.command("pause")}>
          Resume <ArrowRight size={17} />
        </button>
        <button onClick={() => game.command("menu")}>Change activity</button>
        <a href={CHAPTER_HREF["san-fierro"]}>Return to San Fierro</a>
      </div>
    </div>
  );
}
function Instruments({ game }: { game: Runtime }) {
  const run = game.run,
    a = run.player,
    p = a.p;
  const cmd = (action: string) => () => game.command(action);
  const speed = Math.round(p.speed * (game.mph ? 2.23694 : 3.6));
  const warning =
    game.notice ||
    (run.missedCourse && "Off course · Return or reset") ||
    (!a.car.driven
      ? "Parked · E to enter"
      : a.fire && a.fuel > 0
        ? "Fire · Reset vehicle"
        : a.leak
          ? "Fuel leak"
          : a.disabled
            ? "Immobilized · Reset vehicle"
            : a.scraping
              ? "Dragging metal"
              : a.temp > 103
                ? "Overheating"
                : a.body.damage.wheels.some((w) => w > 0.6)
                  ? "Wheel failure"
                  : "");
  const control = (code: string, label: React.ReactNode, name: string) => (
    <button
      aria-label={name}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        run.input.keyDown(code);
      }}
      onLostPointerCapture={() => run.input.keyUp(code)}
      onPointerCancel={() => run.input.keyUp(code)}
      onPointerUp={() => run.input.keyUp(code)}
    >
      {label}
    </button>
  );
  return (
    <div className="pg-hud">
      <div className="pg-objective pg-panel">
        <div className="pg-label">
          <Flag size={13} /> {exercises[run.mode].name}
        </div>
        <div>
          {run.mode === "trial"
            ? (run.finished ? "Finish " : "") +
              run.time.toFixed(2) +
              " s  ·  " +
              Math.floor(run.progress) +
              " / " +
              LAP +
              " m"
            : run.mode === "pursuit"
              ? run.cars.some((c) => c.attacking)
                ? "PIT attempt"
                : run.pitContacts + " PIT contacts · " + Math.floor(run.time) + " s"
              : exercises[run.mode].tip}
        </div>
      </div>
      <div className="pg-tools">
        <button title="Sound (M)" onClick={cmd("mute")}>
          {game.audio.isMuted ? <VolumeX /> : <Volume2 />}
        </button>
        <button title="Reset (R)" onClick={cmd("reset")}>
          <RotateCcw />
        </button>
        <button title="Camera (C)" onClick={cmd("camera")}>
          <Camera />
        </button>
        <button title="Pause and controls (Esc)" onClick={cmd("pause")}>
          <CirclePause />
        </button>
      </div>
      <div className="pg-messages">
        {run.slow && <div>Bullet time ×{run.scale.toFixed(2)}</div>}
        {warning && <div className="pg-warning">{warning}</div>}
        {game.cam > 0 && (
          <div>
            {cameras[game.cam]} {game.cam === 3 ? "· Drag to orbit" : ""}
          </div>
        )}
      </div>
      {game.diagram && (
        <div className="pg-inspect pg-panel">
          <strong>
            {a.body.nodes.length} nodes · {a.body.beams.length} beams
          </strong>
          <div>
            {a.body.yielded} yielded · {a.body.broken} broken
          </div>
          <div>
            {a.body.released.size} parts lost ·{" "}
            {Math.round(
              Math.max(...a.body.nodes.filter((n) => !n.part).map((n) => n.distortion)) * 100,
            )}{" "}
            cm peak offset
          </div>
          <span>Amber yield / red break / blue mount</span>
        </div>
      )}
      <div className="pg-map pg-panel">
        <svg viewBox="-840 -1110 1030 1740" height="128" width="100">
          <polyline
            points={outline}
            fill="none"
            stroke="#cce6ee"
            strokeWidth="36"
            strokeLinejoin="round"
          />
          <rect x="-138" y="-215" width="130" height="285" fill="#ffbe42" opacity=".8" />
          {run.cars.slice(1).map((c) => (
            <circle
              key={c.id}
              cx={c.p.x}
              cy={-c.p.z}
              r="46"
              fill={c.patrol ? "#ff4556" : "#eae1d2"}
            />
          ))}
          <path
            d="M0 -106L74 71L0 36L-74 71Z"
            transform={`translate(${p.x},${-p.z}) rotate(${(-p.yaw * 180) / Math.PI})`}
            fill="#ffbe42"
            stroke="#10202c"
            strokeWidth="18"
          />
        </svg>
        <button aria-label="Inspect structure (I)" title="Structure (I)" onClick={cmd("inspect")}>
          <Diagram game={game} />
          <small>Structure</small>
        </button>
      </div>
      <div className="pg-gauges pg-panel">
        <div className="pg-strip">
          <span>{Math.round(a.rpm)} RPM</span>
          <b>{a.temp.toFixed(0)} °C</b>
          <span>{a.fuel.toFixed(0)} L</span>
        </div>
        <div className="pg-rpm">
          <i style={{ width: a.rpm / 68 + "%" }} />
        </div>
        <div className="pg-dials">
          <button onClick={cmd("units")}>
            {speed}
            <small>{game.mph ? "MPH" : "KM/H"}</small>
          </button>
          <button onClick={cmd("manual")}>
            {!a.car.driven ? "P" : a.car.controls.reverse ? "R" : a.gear}
            <small>{a.manual ? "MAN" : "AUTO"}</small>
          </button>
        </div>
        <div className="pg-strip">
          <button onClick={cmd("abs")}>{a.absActive ? "ABS •" : a.abs ? "ABS" : "ABS OFF"}</button>
          <button onClick={cmd("tc")}>{a.tcActive ? "TC •" : a.tc ? "TC" : "TC OFF"}</button>
          <button onClick={cmd("door")}>{a.car.driven ? "Exit" : "Enter"}</button>
        </div>
      </div>
      <div className="pg-hints">
        {[
          ["WASD", "Drive", ""],
          ["Space", "Slide", ""],
          ["B", "Slow", "slow"],
          ["C", "View", "camera"],
          ["R", "Reset", "reset"],
          ["Esc", "Help", "pause"],
        ].map(([key, label, action]) => (
          <button key={key} disabled={!action} onClick={cmd(action)}>
            <kbd>{key}</kbd>
            {label}
          </button>
        ))}
      </div>
      <div className="pg-touch">
        <div>
          {control("KeyA", <ArrowLeft />, "Steer left")}
          {control("KeyD", <ArrowRight />, "Steer right")}
        </div>
        <div>
          <button onClick={cmd("slow")}>Slow</button>
          {control("Space", "Slide", "Handbrake")}
          {control("KeyS", <ArrowDown />, "Brake")}
          {control("KeyW", <ArrowUp />, "Accelerate")}
        </div>
      </div>
      {a.manual && (
        <div className="pg-shift">
          <button onClick={cmd("down")}>−</button>
          <button onClick={cmd("up")}>+</button>
        </div>
      )}
      {game.paused && <Panel game={game} />}
    </div>
  );
}

export default function ProvingGround() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Runtime>();
  const [, refresh] = useReducer((n) => n + 1, 0);
  const [error, fail] = useState(false);
  useEffect(() => {
    try {
      const runtime = new Runtime(canvas.current!, refresh);
      setGame(runtime);
      return () => runtime.dispose();
    } catch (e) {
      console.error(e);
      fail(true);
    }
  }, []);
  return (
    <main className="pg">
      <canvas ref={canvas} aria-label="San Fierro coastal proving ground" />
      {!game ? (
        <div className="pg-loading">
          <Gauge /> {error ? <a href="/">WebGL unavailable · Return home</a> : "Opening Bayview…"}
        </div>
      ) : game.menu ? (
        <Dispatch game={game} />
      ) : (
        <Instruments game={game} />
      )}
    </main>
  );
}

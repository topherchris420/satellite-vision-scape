import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  Camera,
  Clapperboard,
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  X,
} from "lucide-react";
import type { Playback } from "@/game/joyride/playback";
import { STEP } from "@/game/joyride/simulation";
import { HOWS } from "./instruments";
import "./replay.css";

function download(file: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

type Inspection = NonNullable<ReturnType<Playback["read"]>["report"]>;

function FrameReport({ report }: { report: Inspection | null }) {
  if (!report) return <aside className="joy-frame">Waiting for contact</aside>;
  const corners =
    report.wheels.length === 6 ? ["FL", "FR", "ML", "MR", "RL", "RR"] : ["FL", "FR", "RL", "RR"];
  return (
    <aside className="joy-frame" aria-label="Structural damage">
      <div>
        <strong>{report.kind}</strong>
        <span>{report.kj} kJ crush work</span>
      </div>
      <div>
        Max offset <b>{report.mm} mm</b>
        <span>
          {report.broken} broken {report.broken === 1 ? "link" : "links"}
        </span>
      </div>
      <ul>
        <li>Frame</li>
        <li>Suspension</li>
        <li>Bent</li>
        <li>Broken</li>
      </ul>
      <table aria-label="Wheel damage">
        <thead>
          <tr>
            <th>Wheel</th>
            <th>Toe</th>
            <th>Camber</th>
            <th>Rim</th>
            <th>Strut</th>
          </tr>
        </thead>
        <tbody>
          {report.wheels.map((w, i) => (
            <tr key={i}>
              <th>
                {corners[i]}
                {w.flat && !w.lost && <em> flat</em>}
              </th>
              {w.lost ? (
                <td colSpan={2} className="joy-broken">
                  Detached
                </td>
              ) : (
                <>
                  <td>{w.toe}°</td>
                  <td>{w.camber}°</td>
                </>
              )}
              <td>{w.mm}</td>
              <td>{w.set}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>Rim bend and strut shortening in mm</small>
    </aside>
  );
}

export function Replay({
  player,
  close,
  film,
}: {
  player: Playback;
  close: () => void;
  film?: boolean;
}) {
  const [position, setPosition] = useState(player.read);
  const [saving, save] = useState<"ready" | "saving" | "error" | "movie-error">("ready");
  const drag = useRef({ x: 0, y: 0 });
  const { index, count, duration, impact, time, shot, playing, angle, rate, exporting } = position;
  const name = "Joyride-" + (index + 1) + "-";
  const ended = time >= duration;
  const toggle = () => player.toggle();
  async function photo() {
    save("saving");
    try {
      const frame = await player.photo();
      download(frame, name + time.toFixed(2) + ".png");
      save("ready");
    } catch {
      save("error");
    }
  }
  async function movie() {
    save("ready");
    try {
      const file = await player.movie();
      if (file) download(file, name + angle.replace(" ", "-") + "-" + rate + "x.webm");
    } catch {
      save("movie-error");
    }
  }
  useEffect(() => {
    player.listen(setPosition);
    function key(e: KeyboardEvent) {
      if (e.code === "Escape") {
        e.preventDefault();
        if (player.read().exporting !== null) player.cancelMovie();
        else close();
        return;
      }
      if (e.code === "Space" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (!e.repeat) player.toggle();
      } else if (e.code === "ArrowRight" || e.code === "ArrowLeft") {
        e.preventDefault();
        const delta = e.shiftKey ? 0.25 : STEP;
        player.scrub(player.read().time + (e.code === "ArrowLeft" ? -delta : delta));
      } else if (e.code === "KeyC" && !e.repeat) player.cycle();
      else if (e.code === "KeyX" && !e.repeat) player.inspect();
    }
    function hide() {
      if (document.hidden) {
        player.cancelMovie();
        player.toggle(false);
      }
    }
    window.addEventListener("keydown", key);
    window.addEventListener("resize", player.redraw);
    document.addEventListener("visibilitychange", hide);
    return () => {
      player.listen();
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", player.redraw);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [player, close]);

  function move(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget;
    if (!box.hasPointerCapture(e.pointerId)) return;
    player.orbit(
      (e.clientX - drag.current.x) / box.clientWidth,
      (e.clientY - drag.current.y) / box.clientHeight,
    );
    drag.current = { x: e.clientX, y: e.clientY };
  }
  if (exporting !== null) {
    return (
      <section className="joy-replay joy-export" aria-label="Saving replay">
        <footer>
          <div>
            <b>Saving clip · {exporting}%</b>
            <progress value={exporting} max={100} aria-label="Clip progress" />
            <p>
              {angle} · {rate}× · Keep this tab open
            </p>
          </div>
          <button onClick={player.cancelMovie} title="Cancel (Esc)">
            Cancel
          </button>
        </footer>
      </section>
    );
  }
  return (
    <section className="joy-replay" data-inspect={position.inspect} aria-label="Crash replay">
      <div
        className="joy-orbit"
        aria-hidden
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={move}
        onWheel={(e) => player.zoom(Math.sign(e.deltaY) * 0.09)}
      />
      <header>
        <div>
          <b>
            {film ? "Film" : position.inspect ? "Replay" : "Crash replay"}{" "}
            <span>
              {index + 1} / {count}
            </span>
          </b>
          <h2>{shot.kind === "crash" ? "Wipeout" : HOWS[shot.kind]}</h2>
          <p>
            {Math.round(shot.speed * 3.6)} km/h
            {shot.chain > 1 && " · Chain ×" + shot.chain}
            {shot.joules > 0 &&
              " · " +
                (shot.joules >= 1e6
                  ? (shot.joules / 1e6).toFixed(2) + " MJ"
                  : Math.round(shot.joules / 1e3) + " kJ") +
                " secondary hit"}
          </p>
        </div>
        <button
          className="joy-xray"
          type="button"
          aria-label="Frame X-ray"
          aria-pressed={position.inspect}
          title="Inspect frame and wheels (X)"
          onClick={() => player.inspect()}
        >
          <ScanLine size={18} />
          <span>X-ray</span>
        </button>
        {player.canRecord && (
          <button
            className="joy-save"
            aria-label="Save clip"
            title="Save the full replay in this view and speed as WebM"
            disabled={saving === "saving"}
            onClick={movie}
          >
            <Clapperboard size={18} />
            <span>Save clip</span>
          </button>
        )}
        <button
          className="joy-photo"
          aria-label="Save photo"
          title="Save photo without controls"
          disabled={saving === "saving"}
          onClick={photo}
        >
          <Download size={18} />
          <span>{saving === "saving" ? "Saving…" : "Save photo"}</span>
        </button>
        <button aria-label="Exit replay" title="Exit replay (Esc)" onClick={close}>
          <X size={19} />
        </button>
      </header>
      {position.inspect && <FrameReport report={position.report} />}
      <footer>
        {saving === "error" && <p role="alert">Couldn’t save this frame. Try another angle.</p>}
        {saving === "movie-error" && (
          <p role="alert">Couldn’t encode WebM in this browser. You can still save a photo.</p>
        )}
        <div className="joy-transport">
          <button disabled={count < 2} onClick={() => player.next(-1)} aria-label="Previous impact">
            <ChevronLeft size={20} />
          </button>
          <button
            className="joy-watch"
            aria-label={ended ? "Replay again" : playing ? "Freeze replay" : "Play replay"}
            onClick={toggle}
          >
            {ended ? (
              <RotateCcw size={20} />
            ) : playing ? (
              <Pause size={17} fill="currentColor" />
            ) : (
              <Play size={17} fill="currentColor" />
            )}
          </button>
          <button disabled={count < 2} onClick={() => player.next(1)} aria-label="Next impact">
            <ChevronRight size={20} />
          </button>
          <button onClick={() => player.speed()} aria-label={"Playback speed " + rate + " times"}>
            {rate}×
          </button>
          <button onClick={() => player.cycle()} title="Camera (C)" aria-label={"Camera " + angle}>
            <Camera size={16} />
            {angle}
          </button>
        </div>
        <div className="joy-timeline">
          <span>{time.toFixed(2)} s</span>
          <div>
            <i style={{ left: (100 * impact) / duration + "%" }} aria-hidden />
            <input
              type="range"
              min={0}
              max={duration}
              value={time}
              step="any"
              aria-label="Replay position"
              aria-valuetext={time.toFixed(2) + " seconds"}
              onChange={(e) => player.scrub(e.target.valueAsNumber)}
            />
          </div>
          <span>{duration.toFixed(2)} s</span>
        </div>
        <p>
          Drag to orbit · Scrub to freeze <span>· Scroll to zoom · ← → step one frame</span>
        </p>
      </footer>
    </section>
  );
}

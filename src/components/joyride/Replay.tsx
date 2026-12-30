import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import type { Playback } from "@/game/joyride/playback";
import { STEP } from "@/game/joyride/simulation";
import { HOWS } from "./instruments";
import "./replay.css";

export function Replay({ player, close }: { player: Playback; close: () => void }) {
  const [position, setPosition] = useState(player.read);
  const [saving, save] = useState<"ready" | "saving" | "error">("ready");
  const drag = useRef({ x: 0, y: 0 });
  const { index, count, duration, impact, time, shot, playing, angle, rate } = position;
  const ended = time >= duration;
  const toggle = () => player.toggle();
  async function photo() {
    save("saving");
    try {
      const frame = await player.photo();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(frame);
      link.download = "Joyride-" + (index + 1) + "-" + time.toFixed(2) + ".png";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      save("ready");
    } catch {
      save("error");
    }
  }
  useEffect(() => {
    player.listen(setPosition);
    function key(e: KeyboardEvent) {
      if (e.code === "Escape") {
        e.preventDefault();
        close();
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
    }
    function hide() {
      if (document.hidden) player.toggle(false);
    }
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", hide);
    return () => {
      player.listen();
      window.removeEventListener("keydown", key);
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
  return (
    <section className="joy-replay" aria-label="Crash replay">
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
            Crash replay{" "}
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
          className="joy-save"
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
      <footer>
        {saving === "error" && <p role="alert">Couldn’t save this frame. Try another angle.</p>}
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

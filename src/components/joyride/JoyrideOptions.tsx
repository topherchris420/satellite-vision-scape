import { Headphones, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Grid } from "@/game/joyride/grid";
import type { Settings } from "@/game/joyride/settings";
import { CHECK_SECONDS, listen, type Listening } from "@/game/joyride/sound/check";
import {
  earProfile,
  PROFILE_BYTES,
  readEarProfile,
  selectEarProfile,
  type EarProfile,
} from "@/game/joyride/sound/profile";

type Change = <K extends keyof Settings>(key: K, value: Settings[K]) => void;

function PersonalEars({ stop }: { stop: () => void }) {
  const [profile, show] = useState(earProfile);
  const [error, message] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const choose = (value?: EarProfile) => {
    stop();
    selectEarProfile(value);
    show(value);
    message("");
  };
  async function open(input: HTMLInputElement) {
    const selected = input.files?.[0];
    input.value = "";
    if (!selected) return;
    if (selected.size !== PROFILE_BYTES) {
      message("Choose a .jhr file made with the Joyride converter.");
      return;
    }
    try {
      const data = await selected.arrayBuffer();
      if (file.current === input) choose(readEarProfile(data));
    } catch (e) {
      message(e instanceof Error ? e.message : "Could not read this file.");
    }
  }
  return (
    <details className="joy-ears">
      <summary>Ear filters · {profile ? "Personal HRTF" : "KEMAR"}</summary>
      <small>
        {profile
          ? `Ear spacing ${Math.round(profile.ear * 2000)} mm · Measured at ${+profile.distance.toFixed(2)} m. Use Standard head size for the recorded timing.`
          : "KEMAR is the default measured head. To use your own SOFA measurements, convert them locally from the project folder."}
      </small>
      {!profile && <code>python3 scripts/audio/pack-kemar.py ears.sofa --personal ears.jhr</code>}
      <input ref={file} type="file" hidden accept=".jhr" onChange={(e) => void open(e.target)} />
      <div>
        <button onClick={() => file.current?.click()}>Load .jhr</button>
        {profile && <button onClick={() => choose()}>Use KEMAR</button>}
      </div>
      <small>Only this tab uses your file. Nothing is uploaded or saved.</small>
      {error && <small role="alert">{error}</small>}
    </details>
  );
}

function SoundCheck({ sound, audioMode, headSize }: Settings) {
  const active = useRef<ReturnType<typeof listen>>(null);
  const [position, update] = useState<Listening | "unavailable" | null>(null);
  const playing = position && position !== "unavailable" ? position : null;
  const stop = () => {
    active.current?.close();
    active.current = null;
    update(null);
  };
  useEffect(() => () => active.current?.close(), []);
  useEffect(() => {
    if (!sound) stop();
    else active.current?.configure({ audioMode, headSize });
  }, [sound, audioMode, headSize]);

  function toggle() {
    if (active.current) return stop();
    active.current = listen({ audioMode, headSize }, (value) => {
      if (!value || value === "unavailable") active.current = null;
      update(value);
    });
    update(active.current ? { renderer: "", cue: "Starting…", elapsed: 0 } : "unavailable");
  }

  return (
    <>
      {audioMode === "measured" && <PersonalEars stop={stop} />}
      <div className="joy-listen">
        <button onClick={toggle} disabled={!sound}>
          {playing ? <Square size={15} fill="currentColor" /> : <Headphones size={17} />}
          {playing ? "Stop test" : "Test sound"}
        </button>
        <div role="status">
          <b>
            {playing
              ? playing.cue
              : !sound
                ? "Sound off"
                : position === "unavailable"
                  ? "Audio unavailable"
                  : "Drive-by · " + CHECK_SECONDS + " s"}
          </b>
          <small>
            {playing
              ? playing.renderer
              : !sound
                ? "Enable sound above to listen."
                : "Start with low volume."}
          </small>
        </div>
        {playing && (
          <progress aria-label="Sound test" value={playing.elapsed} max={CHECK_SECONDS} />
        )}
      </div>
    </>
  );
}

function Choice<K extends keyof Settings>({
  legend,
  name,
  value,
  options,
  change,
  disabled,
  note,
}: {
  legend: string;
  name: K;
  value: Settings[K];
  options: readonly (readonly [Settings[K], string])[];
  change: Change;
  disabled?: boolean;
  note?: string;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend>{legend}</legend>
      <div className="joy-choice">
        {options.map(([option, label]) => (
          <label key={label}>
            <input
              type="radio"
              name={"joy-" + name}
              checked={value === option}
              onChange={() => change(name, option)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      {note && <small>{note}</small>}
    </fieldset>
  );
}

const switches = [
  ["autoGas", "Auto gas", "Accelerates for you. Brake and drift still work."],
  ["ghost", "Best-run ghost", "Shows your fastest escape on the road, with the gap in seconds."],
  [
    "cuts",
    "Takedown camera",
    "Leaves the car for a second to show a big hit. Off keeps you in your seat.",
  ],
  [
    "flashing",
    "Flashing lights",
    "Turn off for steady police lights, no lightning and no blast flash.",
  ],
  ["contrast", "High-contrast HUD", "Solid panels behind the instruments."],
  ["captions", "Captions", "Radio lines, lock tones, thunder and explosions."],
  ["rumble", "Controller rumble", "Impacts, landings, locked wheels and rails."],
] as const;

export function JoyrideOptions({
  settings,
  change,
  running,
  grid = null,
  close,
}: {
  settings: Settings;
  change: Change;
  /** A paused run is waiting. Rebuilding the renderer would lose it. */
  running: boolean;
  /** A race that is set up for you decides the conditions. */
  grid?: Grid | null;
  close: () => void;
}) {
  const rival = grid?.target?.name;
  return (
    <div className="joy-content joy-options">
      <h2>Options</h2>
      <Choice
        legend="Spatial sound"
        name="audioMode"
        value={settings.audioMode}
        options={[
          ["measured", "Headphones"],
          ["native", "Browser HRTF"],
          ["speakers", "Speakers"],
        ]}
        change={change}
        note="Headphones uses measured ear responses for each source. Turn off virtual surround on your device. Browser HRTF uses less CPU."
      />
      {settings.audioMode === "measured" && (
        <Choice
          legend="Head size"
          name="headSize"
          value={settings.headSize}
          options={[
            [0.92, "Small"],
            [1, "Standard"],
            [1.08, "Large"],
          ]}
          change={change}
          note="Changes the timing between ears. Pick the setting that makes passing cars easiest to locate."
        />
      )}
      <SoundCheck {...settings} />
      <Choice
        legend="Graphics"
        name="graphics"
        value={settings.graphics}
        options={[
          ["auto", "Auto"],
          ["light", "Light"],
          ["full", "Full"],
        ]}
        change={change}
        disabled={running}
        note={
          running
            ? "Finish or leave this run to change the graphics path."
            : "Full adds soft shadows, ambient occlusion, light shafts, motion blur and road reflections. Auto picks for this device."
        }
      />
      <Choice
        legend="Rendering"
        name="webgpu"
        value={settings.webgpu}
        options={[
          [true, "WebGPU auto"],
          [false, "WebGL 2"],
        ]}
        change={change}
        disabled={running}
        note="WebGPU adds depth-tested sparks, glass, spray and impact light over the WebGL 2 scene. Falls back automatically."
      />
      {settings.event !== "pursuit" && (
        <Choice
          legend="Weather"
          name="dry"
          value={settings.dry}
          options={[
            [false, "Rain"],
            [true, "Dry"],
          ]}
          change={change}
          disabled={running || !!grid}
          note={
            grid
              ? "This race sets its own weather. Choose another event to change it."
              : "A dry road gives both cars more grip. Weather conditions have separate records, medals and ghosts."
          }
        />
      )}
      <Choice
        legend="Police helicopter"
        name="helicopter"
        value={settings.helicopter}
        options={[
          [true, "Air One"],
          [false, "Classic"],
        ]}
        change={change}
        disabled={running || !!grid}
        note={
          grid
            ? "This race decides whether Air One flies."
            : "Air One fires missiles that break up the road. Classic is the course without it. Each keeps its own records and ghost."
        }
      />
      <Choice
        legend="Touch steering"
        name="touchSteer"
        value={settings.touchSteer}
        options={[
          ["slide", "Slide"],
          ["buttons", "Buttons"],
        ]}
        change={change}
        note="Slide a thumb a little for a gentle turn or a lot for a hard one. Buttons always turn fully."
      />
      <Choice
        legend="Sharpness"
        name="resolution"
        value={settings.resolution}
        options={[
          [1, "100%"],
          [0.75, "75%"],
          [0.5, "50%"],
        ]}
        change={change}
        note="A lower ceiling is faster. The HUD stays sharp."
      />
      <Choice
        legend="Camera motion"
        name="motion"
        value={settings.motion}
        options={[
          ["full", "Full"],
          ["reduced", "Reduced"],
        ]}
        change={change}
        note="Reduced removes shake, lean, zoom, motion blur, slow motion and camera cuts."
      />
      <Choice
        legend="HUD size"
        name="hud"
        value={settings.hud}
        options={[
          [1, "100%"],
          [1.2, "120%"],
          [1.4, "140%"],
        ]}
        change={change}
      />
      <div className="joy-switches">
        {switches.map(([key, label, note]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={settings[key]}
              onChange={(e) => change(key, e.target.checked)}
            />
            <span>
              {rival && key === "ghost" ? rival + " ghost" : label}
              <small>
                {rival && key === "ghost"
                  ? "Show the car to beat and your gap to it in seconds."
                  : note}
              </small>
            </span>
          </label>
        ))}
      </div>
      <div className="joy-cta">
        <button onClick={close}>Done</button>
      </div>
    </div>
  );
}

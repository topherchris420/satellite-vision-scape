import type { Settings } from "@/game/joyride/settings";

type Change = <K extends keyof Settings>(key: K, value: Settings[K]) => void;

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
  close,
}: {
  settings: Settings;
  change: Change;
  /** A paused run is waiting. Rebuilding the renderer would lose it. */
  running: boolean;
  close: () => void;
}) {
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
        note="Headphones uses measured ear responses for each source. Turn off virtual surround on your device. Browser HRTF is the lighter fallback."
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
      <Choice
        legend="Police helicopter"
        name="helicopter"
        value={settings.helicopter}
        options={[
          [true, "Air One"],
          [false, "Classic"],
        ]}
        change={change}
        disabled={running}
        note="Air One fires missiles that break up the road. Classic is the course without it. Each keeps its own records and ghost."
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
              {label}
              <small>{note}</small>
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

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
  ["flashing", "Flashing lights", "Turn off for steady police lights and no lightning flash."],
  ["contrast", "High-contrast HUD", "Solid panels behind the instruments."],
  ["captions", "Captions", "Radio lines and thunder."],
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
            : "Light drops road reflections and thins the rain. Auto picks for this device."
        }
      />
      <Choice
        legend="Final act"
        name="aerialFinale"
        value={settings.aerialFinale}
        options={[
          [false, "Classic"],
          [true, "Aerial chase"],
        ]}
        change={change}
        disabled={running}
        note="Optional unranked finale: scripted aerial spectacle and torn pavement. Classic records stay separate."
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
        note="Reduced removes shake, lean, zoom and speed blur."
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

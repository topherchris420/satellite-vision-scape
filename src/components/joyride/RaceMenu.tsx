import { AlarmClock, Clock3, CloudRain, Flag, Siren, Sun, Zap } from "lucide-react";
import { LENGTH, path, RAMPS, YARD } from "@/game/joyride/course";
import { FACILITY } from "@/game/joyride/facility";
import { FILM_RUN } from "@/game/joyride/filmRace";
import type { JoyrideState } from "@/game/joyride/model";
import { RULES } from "@/game/joyride/rules";
import type { Settings } from "@/game/joyride/settings";
import { RUSH_BANK, rushPrize } from "@/game/joyride/takedown";

type Event = Settings["event"];
type Selection = {
  settings: Settings;
  change: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
};

const events = [
  { id: "takedown", label: "Takedown", icon: Zap },
  { id: "rush", label: "Dome Rush", icon: AlarmClock },
  { id: "duel", label: "Duel", icon: Flag },
  { id: "pursuit", label: "Pursuit", icon: Siren },
] as const;
const driving = (dry: boolean) =>
  [
    {
      id: "arcade",
      label: "Arcade",
      note: "Anti-lock brakes, stability control and longer warnings",
    },
    {
      id: "expert",
      label: "Expert",
      note: dry
        ? "No assists and shorter warnings"
        : "No assists, less grip in rain and shorter warnings",
    },
  ] as const;

export function Events({ settings, change }: Selection) {
  return (
    <fieldset className="joy-select joy-events">
      <legend>Event</legend>
      {events.map(({ id, label, icon: Icon }) => (
        <label key={id}>
          <input
            type="radio"
            name="joy-event"
            value={id}
            checked={settings.event === id}
            onChange={() => change("event", id)}
          />
          <span>
            <Icon aria-hidden size={19} />
            {label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function Difficulty({ settings, change }: Selection) {
  const weather = settings.event !== "pursuit";
  const clear = weather && settings.dry;
  return (
    <div className="joy-rules">
      <fieldset className="joy-select">
        <legend>Driving</legend>
        {driving(clear).map(({ id, label, note }) => (
          <label key={id} title={note}>
            <input
              type="radio"
              name="joy-mode"
              value={id}
              checked={settings.mode === id}
              onChange={() => change("mode", id)}
              aria-description={note}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <label
        className="joy-air"
        title="The police helicopter fires at the red marker. Clear it before impact."
      >
        <input
          type="checkbox"
          aria-label="Police helicopter"
          checked={settings.helicopter}
          aria-description="Dodge missiles and avoid the craters they leave."
          onChange={(e) => change("helicopter", e.target.checked)}
        />
        <span>
          {weather ? "Air One" : "Police helicopter"} <i aria-hidden />
        </span>
      </label>
      {weather && (
        <label
          className="joy-air joy-weather"
          title={
            clear
              ? "Dry road and clear sky. Switch to rain."
              : "Storm and standing water. Switch to dry roads."
          }
        >
          <input
            type="checkbox"
            aria-label="Dry weather"
            aria-description="Clear skies and more grip. Dry races keep their own times, medals and ghosts."
            checked={settings.dry}
            onChange={(e) => change("dry", e.target.checked)}
          />
          <span>
            {clear ? <Sun size={16} aria-hidden /> : <CloudRain size={16} aria-hidden />}
            {clear ? "Dry" : "Rain"}
          </span>
        </label>
      )}
    </div>
  );
}

const start = (event: Event) => (event === "rush" ? YARD.start : 0);
const length = (event: Event) => ((LENGTH - start(event)) / 1000).toFixed(2);

function difference(n: number, digits = 0) {
  return (n < 0 ? "−" : n > 0 ? "+" : "") + Math.abs(n).toFixed(digits);
}

/** A race in simulation time, independent of cinematic cuts and slow motion. */
export function FilmTarget({ run }: { run: JoyrideState | null }) {
  const { ghost, takedowns, chain } = FILM_RUN;
  const game = run?.takedown;
  const finished = run?.status === "escaped";
  return (
    <div className="joy-target">
      <div>
        <strong>Dome Rush</strong> Arcade · Stock · Rain · Air One
      </div>
      <table aria-label="Dome Rush film comparison">
        <thead>
          <tr>
            <td />
            <th scope="col">Time</th>
            <th scope="col">Takedowns</th>
            <th scope="col">Chain</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Film</th>
            <td>{ghost.time.toFixed(2)} s</td>
            <td>{takedowns}</td>
            <td>×{chain}</td>
          </tr>
          {run && game && (
            <>
              <tr>
                <th scope="row">You</th>
                <td>{finished ? run.elapsed.toFixed(2) + " s" : "DNF"}</td>
                <td>{game.log.length}</td>
                <td>×{game.bestChain}</td>
              </tr>
              <tr>
                <th scope="row">Gap</th>
                <td>{finished ? difference(run.elapsed - ghost.time, 2) + " s" : "—"}</td>
                <td>{difference(game.log.length - takedowns)}</td>
                <td>{difference(game.bestChain - chain)}</td>
              </tr>
            </>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Briefing({
  settings: { event, mode, ghost },
  touch,
  pad,
  filmRace = false,
}: {
  settings: Settings;
  touch: boolean;
  pad: boolean;
  filmRace?: boolean;
}) {
  const limit = RULES[mode][event === "pursuit" ? "limit" : event === "duel" ? "takedown" : event];
  const action = touch
    ? "Tap a Ram button to sideswipe"
    : pad
      ? "Flick the right stick to ram"
      : "Tap Q or E to ram";
  return (
    <div className="joy-briefing" aria-live="polite">
      <h2>
        {event === "rush"
          ? "Rolling start"
          : event === "duel"
            ? "Beat the coupé"
            : event === "takedown"
              ? "Wreck the patrol"
              : "Lose the tail"}
        <span>{length(event)} km</span>
        <span>
          <Clock3 size={15} aria-hidden /> {limit} s
        </span>
      </h2>
      <p>
        {filmRace ? (
          <>
            {action}. Earn {rushPrize("slam")} s per takedown or {rushPrize("counter")} s for a
            counter.{" "}
            {ghost
              ? "The cyan ghost follows the scripted run. A negative gap means you’re ahead."
              : "See your gap to the scripted run by turning on Film ghost in Options."}
          </>
        ) : event === "rush" ? (
          <>
            Start at 144 km/h. {action}. Earn {rushPrize("slam")} s per takedown,{" "}
            {rushPrize("counter")} s for counters or revenge and {rushPrize("pileup")} s for
            the first hit in a pile-up. Bank up to {RUSH_BANK} s.
          </>
        ) : event === "duel" ? (
          <>
            Cross first. The gold car can ram you, jump roadblocks and recover from a wreck.{" "}
            {action} back.
          </>
        ) : event === "takedown" ? (
          <>
            {action} left or right. Hit a flashing cruiser for a counter. Chain takedowns for cash
            and a full nitro tank.
          </>
        ) : (
          <>
            Drift to refill nitro, then boost over three roadblocks. Brake or swerve when a cruiser
            pulls alongside.
          </>
        )}
      </p>
    </div>
  );
}

// The same rigid transform as the in-car radar, rotated to read from left
// to right. One SVG unit is one world metre. No second copy of the survey.
function dot(s: number) {
  const { x, z } = path(s);
  return { cx: Math.round(-z), cy: Math.round(x) };
}
const route = (from: number) =>
  Array.from({ length: (LENGTH - from) / 10 + 1 }, (_, i) => {
    const { cx, cy } = dot(from + i * 10);
    return cx + "," + cy;
  }).join(" ");
const full = route(0),
  sprint = route(YARD.start);
const finish = dot(LENGTH);

export function CourseProfile({ event }: { event: Event }) {
  const begin = start(event);
  const jumps = RAMPS.filter((r) => r.s > begin);
  return (
    <figure className="joy-course">
      <svg
        viewBox="-70 -50 2050 640"
        role="img"
        aria-label={
          length(event) +
          " km fictional route past the surveyed domes, " +
          jumps.length +
          (jumps.length === 1 ? " jump" : " jumps")
        }
      >
        <g fill="#e6e9ff44" stroke="#f4f6ffcc" strokeWidth={4}>
          {FACILITY.domes.map(({ id, at, radius }) => (
            <circle key={id} cx={-at[1]} cy={at[0]} r={radius} />
          ))}
        </g>
        <g fill="none" strokeLinejoin="round" strokeLinecap="round">
          <polyline points={full} stroke="#07081d" strokeWidth={30} />
          {begin > 0 && (
            <polyline points={full} stroke="#b7bbd680" strokeWidth={9} strokeDasharray="16 23" />
          )}
          <polyline points={begin ? sprint : full} stroke="var(--acid)" strokeWidth={14} />
        </g>
        {jumps.map(({ s }) => (
          <circle key={s} {...dot(s)} r={18} fill="#fff" stroke="#0a0a19" strokeWidth={5} />
        ))}
        <circle {...dot(begin)} r={30} fill="var(--pink)" stroke="#fff" strokeWidth={8} />
        <g transform={`translate(${finish.cx} ${finish.cy})`} stroke="#fff" strokeWidth={7}>
          <path d="M0 0V-117h84v63H0" fill="#fff" />
          <path d="M0-117h28v31H0zM56-117h28v31H56zM28-86h28v32H28z" fill="#09071c" stroke="none" />
        </g>
      </svg>
      <figcaption>
        <b>Fictional course</b> · {jumps.length} {jumps.length === 1 ? "jump" : "jumps"}
        <small>
          Exterior based on the{" "}
          <a
            href="https://nautilus.org/briefing-books/australian-defence-facilities/pine-gap/table-and-photokey-of-antennas-at-pine-gap/"
            target="_blank"
            rel="noreferrer"
          >
            2016 public antenna survey
          </a>
        </small>
      </figcaption>
    </figure>
  );
}

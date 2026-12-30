import { ArrowLeft } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type Ref,
  type WheelEvent,
} from "react";
import {
  KINDS,
  mixed,
  plateText,
  SHOP,
  STANCE,
  type Kind,
  type Look,
  type Rgb,
  type Stance,
} from "@/game/joyride/catalog";
import {
  buy,
  DIAL_KEYS,
  DIALS,
  MOST,
  PARTS,
  price,
  REACH,
  tune,
  wearing,
  type Build,
  type Dial,
  type Garage as Owned,
  type Item,
  type Part,
} from "@/game/joyride/garage";
import type { Runtime } from "@/game/joyride/runtime";
import type { Spot } from "@/game/joyride/showroom";

const NAMES: Record<Kind, string> = {
  paint: "Paint",
  finish: "Finish",
  livery: "Livery",
  accent: "Livery colour",
  roof: "Roof",
  cabin: "Seats and trim",
  tint: "Window tint",
  wheel: "Wheels",
  rim: "Wheel colour",
  spoiler: "Rear wing",
  lip: "Front lip",
  skirt: "Sills",
  arch: "Arches",
  hood: "Bonnet",
  exhaust: "Exhaust",
  flame: "Nitrous flame",
  neon: "Underglow",
  head: "Headlights",
  tail: "Tail lights",
};
const UPGRADES: Record<Part, [name: string, text: string]> = {
  engine: ["Engine", "Pulls harder and runs faster."],
  nitro: ["Nitrous", "Pushes harder, and the tank lasts longer."],
  armour: ["Armour", "Every hit does less damage."],
  ram: ["Ram bar", "Hits cruisers harder. It shows on the car."],
};
type Extra = "stance" | "plate" | "upgrades" | "tuning";
const TABS: { name: string; holds: (Kind | Extra)[] }[] = [
  { name: "Paint", holds: ["paint", "finish", "livery", "accent"] },
  { name: "Body", holds: ["lip", "hood", "arch", "skirt", "spoiler", "exhaust"] },
  { name: "Wheels", holds: ["wheel", "rim", "stance"] },
  { name: "Trim", holds: ["tint", "roof", "cabin", "plate"] },
  { name: "Lights", holds: ["neon", "head", "tail", "flame"] },
  { name: "Upgrades", holds: ["upgrades", "tuning"] },
];
const isKind = (id: Kind | Extra): id is Kind => (KINDS as string[]).includes(id);
const dollars = (n: number) => "$" + n.toLocaleString("en-US");

/** A colour of the catalogue as the screen shows it. */
const css = ([r, g, b]: Rgb) =>
  `rgb(${[r, g, b].map((v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2))).join(" ")})`;
function swatch(kind: Kind, id: string, look: Look): string | null {
  if (kind === "paint" && id === "mix") return css(mixed(look.mix));
  const e = SHOP[kind].find((o) => o.id === id)!;
  if ("rgb" in e && e.rgb && kind !== "tint") return css(e.rgb as Rgb);
  if ("hex" in e) return e.hex ? "#" + e.hex.toString(16).padStart(6, "0") : null;
  return null;
}

const figures = (build: Build) => {
  const t = tune(build);
  return [
    ["Top speed", Math.round(t.top * 3.6), "km/h"],
    ["Push", +t.throttle.toFixed(1), "m/s²"],
    ["Push on nitrous", +t.nitro.toFixed(1), "m/s²"],
    ["Full tank lasts", +(100 / t.burn).toFixed(1), "s"],
    ["Grip", Math.round(t.grip * 100), "%"],
    ["Damage taken", Math.round(t.armour * 100), "%"],
    ["Hitting power", Math.round(t.ram * 100), "%"],
  ] as const;
};

function Slider({
  name,
  value,
  least,
  most,
  low,
  high,
  onChange,
  onFocus,
  track,
}: {
  name: string;
  value: number;
  least: number;
  most: number;
  low: string;
  high: string;
  onChange: (value: number) => void;
  onFocus: () => void;
  track?: string;
}) {
  return (
    <label className="garage-slider">
      <span>{name}</span>
      <input
        type="range"
        min={least}
        max={most}
        step={1}
        value={value}
        style={track ? ({ "--track": track } as CSSProperties) : undefined}
        className={track ? "garage-hue" : undefined}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={onFocus}
        onFocus={onFocus}
      />
      <small>
        <span>{low}</span>
        <span>{high}</span>
      </small>
    </label>
  );
}

/**
 * The car stands on the road by the domes and wears whatever is under your
 * finger. Nothing is spent until you press the button that says how much.
 */
export function Garage({
  garage,
  change,
  stock,
  setStock,
  runtime,
  close,
  panel,
}: {
  garage: Owned;
  change: (next: Owned) => void;
  /** Races leave the upgrades here. */
  stock: boolean;
  setStock: (on: boolean) => void;
  runtime: Runtime;
  close: () => void;
  panel: Ref<HTMLElement>;
}) {
  const [tab, setTab] = useState(0);
  /** Chosen but not paid for, and under the pointer. */
  const [pick, setPick] = useState<Item | null>(null);
  const [hover, setHover] = useState<Item | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const shown = hover ?? pick;
  const look = shown ? wearing(garage.look, shown) : garage.look;
  const next = (item: Item | null): Build =>
    item?.kind === "part" && garage.build[item.part] < MOST
      ? { ...garage.build, [item.part]: garage.build[item.part] + 1 }
      : garage.build;
  const build = next(shown);

  useEffect(() => {
    runtime.garage(true);
    return () => runtime.garage(false);
  }, [runtime]);
  // Building a part takes a moment. A pointer crossing the list should not build all of them.
  const worn = JSON.stringify([look, build.ram]);
  useEffect(() => {
    const [look, ram] = JSON.parse(worn) as [Look, number];
    const wait = window.setTimeout(() => runtime.dress(look, { ...garage.build, ram }), 60);
    return () => window.clearTimeout(wait);
  }, [worn, runtime, garage.build]);

  const inspect = (spot: Spot) => runtime.inspect(spot);
  function choose(item: Item) {
    const cost = price(garage, item);
    if (cost === 0) {
      change(buy(garage, item));
      setPick(null);
    } else setPick(item);
  }
  function open(index: number) {
    setTab(index);
    setPick(null);
    setHover(null);
    scroll.current?.scrollTo(0, 0);
    const first = TABS[index].holds[0];
    inspect(first === "upgrades" ? "tuning" : (first as Spot));
  }
  const same = (a: Item | null, b: Item) => JSON.stringify(a) === JSON.stringify(b);

  function options(kind: Kind) {
    const colours = kind !== "tint" && SHOP[kind].some((e) => "rgb" in e || "hex" in e);
    return (
      <fieldset key={kind} className={colours ? "garage-chips" : "garage-rows"}>
        <legend>{NAMES[kind]}</legend>
        {SHOP[kind].map((e) => {
          const item = { kind, id: e.id } as Item;
          const cost = price(garage, item);
          const fitted = garage.look[kind] === e.id;
          const colour = colours ? swatch(kind, e.id, garage.look) : null;
          const state = fitted ? "Fitted" : cost ? dollars(cost) : e.price ? "Yours" : "Free";
          return (
            <button
              key={e.id}
              type="button"
              aria-pressed={fitted}
              data-picked={same(pick, item) || undefined}
              aria-label={`${NAMES[kind]}: ${e.name}, ${state}`}
              title={colours ? `${e.name}, ${state}` : undefined}
              onPointerEnter={(p) => {
                if (p.pointerType !== "mouse") return;
                setHover(item);
                inspect(kind);
              }}
              onPointerLeave={() => setHover(null)}
              onFocus={() => {
                setHover(item);
                inspect(kind);
              }}
              onBlur={() => setHover(null)}
              onClick={() => choose(item)}
            >
              {colours ? (
                <i style={colour ? { background: colour } : undefined} data-none={!colour} />
              ) : (
                <>
                  {e.name}
                  <small>{state}</small>
                </>
              )}
            </button>
          );
        })}
        {kind === "paint" && look.paint === "mix" && (
          <div className="garage-mix">
            {(["Hue", "Saturation", "Lightness"] as const).map((name, i) => (
              <Slider
                key={name}
                name={name}
                value={garage.look.mix[i]}
                least={0}
                most={i ? 100 : 359}
                low={["", "Grey", "Dark"][i]}
                high={["", "Vivid", "Light"][i]}
                track={
                  i
                    ? undefined
                    : "linear-gradient(90deg,red,yellow,lime,cyan,blue,magenta,red)"
                }
                onFocus={() => inspect("paint")}
                onChange={(value) => {
                  const mix = [...garage.look.mix] as Look["mix"];
                  mix[i] = value;
                  change({ ...garage, look: { ...garage.look, mix } });
                }}
              />
            ))}
          </div>
        )}
      </fieldset>
    ); // prettier-ignore
  }

  const stance = (
    <fieldset key="stance" className="garage-dials">
      <legend>Stance</legend>
      {(Object.keys(STANCE) as (keyof Stance)[]).map((key) => (
        <Slider
          key={key}
          {...STANCE[key]}
          least={0}
          value={garage.look.stance[key]}
          onFocus={() => inspect(key === "size" ? "wheel" : "stance")}
          onChange={(value) =>
            change({
              ...garage,
              look: { ...garage.look, stance: { ...garage.look.stance, [key]: value } },
            })
          }
        />
      ))}
    </fieldset>
  );
  const plate = (
    <fieldset key="plate" className="garage-plate">
      <legend>Number plate</legend>
      <input
        type="text"
        value={garage.look.plate}
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        aria-label="Number plate, up to seven letters and figures"
        onFocus={() => inspect("plate")}
        onChange={(e) =>
          change({ ...garage, look: { ...garage.look, plate: plateText(e.target.value) } })
        }
      />
      <small>Seven letters and figures at most.</small>
    </fieldset>
  );
  const upgrades = (
    <fieldset key="upgrades" className="garage-parts">
      <legend>Upgrades</legend>
      {PARTS.map((part) => {
        const item: Item = { kind: "part", part };
        const cost = price(garage, item);
        const level = garage.build[part];
        const [name, text] = UPGRADES[part];
        return (
          <button
            key={part}
            type="button"
            disabled={cost === null}
            data-picked={same(pick, item) || undefined}
            onPointerEnter={(p) => {
              if (p.pointerType !== "mouse") return;
              setHover(item);
              inspect(part);
            }}
            onPointerLeave={() => setHover(null)}
            onFocus={() => {
              setHover(item);
              inspect(part);
            }}
            onBlur={() => setHover(null)}
            onClick={() => choose(item)}
          >
            <b>{name}</b>
            <span className="garage-level" aria-label={`Level ${level} of ${MOST}`}>
              {Array.from({ length: MOST }, (_, i) => (
                <i key={i} data-on={i < level || undefined} />
              ))}
            </span>
            <small>{text}</small>
            <em>{cost === null ? "All fitted" : dollars(cost)}</em>
          </button>
        );
      })}
      <label className="garage-stock">
        <input type="checkbox" checked={stock} onChange={(e) => setStock(e.target.checked)} />
        <span>
          Race without upgrades and tuning
          <small>
            The looks stay on. A stock car and a changed one keep separate records and ghosts.
          </small>
        </span>
      </label>
    </fieldset>
  );
  const before = figures(garage.build),
    after = figures(build);
  const tuning = (
    <fieldset key="tuning" className="garage-dials">
      <legend>Tuning</legend>
      {DIAL_KEYS.map((dial: Dial) => (
        <Slider
          key={dial}
          {...DIALS[dial]}
          least={-REACH}
          most={REACH}
          value={garage.build[dial]}
          onFocus={() => inspect(dial)}
          onChange={(value) =>
            change({ ...garage, build: { ...garage.build, [dial]: value } })
          }
        />
      ))}
      <table>
        <caption className="sr-only">What the car does with this build</caption>
        <tbody>
          {before.map(([name, value, unit], i) => {
            const by = +(after[i][1] - value).toFixed(1);
            return (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>
                  {after[i][1]} {unit}
                </td>
                <td>{by ? (by > 0 ? "+" : "−") + Math.abs(by) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </fieldset>
  ); // prettier-ignore
  const extras = { stance, plate, upgrades, tuning };

  // Turning the car with a finger or the mouse.
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const stage = {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      const from = drag.current;
      if (!from || from.id !== e.pointerId) return;
      runtime.orbit((from.x - e.clientX) * 0.32, (e.clientY - from.y) * 0.2);
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    },
    onLostPointerCapture() {
      drag.current = null;
    },
    onWheel(e: WheelEvent<HTMLDivElement>) {
      runtime.zoom(Math.exp(e.deltaY * 0.0011));
    },
  };

  const cost = pick && price(garage, pick);
  const name =
    pick &&
    (pick.kind === "part"
      ? `${UPGRADES[pick.part][0]} level ${garage.build[pick.part] + 1}`
      : SHOP[pick.kind].find((e) => e.id === pick.id)!.name);
  const short = cost ? cost - garage.cash : 0;
  return (
    <section ref={panel} className="joy-garage" aria-label="Garage">
      <div className="garage-stage" {...stage} aria-hidden="true" />
      <div className="garage-panel">
        <header>
          <button type="button" onClick={close}>
            <ArrowLeft size={17} /> Back to the road
          </button>
          <output aria-label="Money">{dollars(garage.cash)}</output>
        </header>
        <div className="garage-tabs" role="tablist" aria-label="Parts of the car">
          {TABS.map(({ name }, i) => (
            <button
              key={name}
              type="button"
              role="tab"
              id={"garage-tab-" + i}
              aria-selected={tab === i}
              aria-controls="garage-list"
              onClick={() => open(i)}
            >
              {name}
            </button>
          ))}
        </div>
        <div
          ref={scroll}
          className="garage-list"
          id="garage-list"
          role="tabpanel"
          aria-labelledby={"garage-tab-" + tab}
        >
          {TABS[tab].holds.map((id) => (isKind(id) ? options(id) : extras[id]))}
        </div>
        <footer aria-live="polite">
          {pick && cost ? (
            <>
              <p>
                <b>{name}</b>
                {short > 0 && <small>You need {dollars(short)} more.</small>}
              </p>
              <button
                type="button"
                className="garage-buy"
                disabled={short > 0}
                onClick={() => {
                  change(buy(garage, pick));
                  setPick(null);
                }}
              >
                Buy for {dollars(cost)}
              </button>
            </>
          ) : (
            <p>
              <small>
                {garage.cash
                  ? "Pick something to see it on the car. Drag the car to turn it."
                  : "Takedowns pay for parts, and an escape pays $500 more. Drag the car to turn it."}
              </small>
            </p>
          )}
        </footer>
      </div>
    </section>
  );
}

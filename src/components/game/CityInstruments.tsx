import type { CityStoryLayer } from "@/game/campaign/CityStoryLayer";
import type { CityLife } from "@/game/city/CityLife";
import { EDGE_BLIPS, storyDestination, streetBlips, type Blip, type BlipKind } from "@/game/city/blips";
import { AVENUE, CITY_BLOCKS, CITY_BOUNDS } from "@/game/world/buildCityWorld";

/** North-up radar. The engine looks along +Z with -X to the player's right. */
export function StreetMap({ mission: m }: { mission: CityStoryLayer }) {
  const van = m.van.physics;
  const dest = storyDestination(m);
  return (
    <CityRadar
      game={m.game}
      dest={dest}
      wagon={m.wagon.physics}
      traffic={m.phase === "free" ? null : van}
      trafficLabel="Delivery van"
      blips={streetBlips(m.life)}
      flash={m.life.elapsed}
    />
  );
}

function BlipMark({ kind, flash, letter, color }: { kind: BlipKind; flash: number; letter?: string; color?: string }) {
  const on = Math.floor(flash * 4) % 2 === 0;
  switch (kind) {
    case "contact":
      return (
        <g>
          <circle r="4.8" fill={color ?? "#ffcf5a"} stroke="#0b0b0b" strokeWidth="1" />
          <text y="2.6" textAnchor="middle" fontSize="7" fontWeight="900" fill="#141414">
            {letter}
          </text>
        </g>
      );
    case "raider":
      return <rect x="-3.4" y="-3.4" width="6.8" height="6.8" transform="rotate(45)" fill="#ff3b30" stroke="#0b0b0b" strokeWidth="1" />;
    case "target":
      return <path d="M0 -4.4 4 3.4 -4 3.4Z" fill={on ? "#ff5a4a" : "#ffd25e"} stroke="#0b0b0b" strokeWidth="1" />;
    case "police":
      return <rect x="-3" y="-3" width="6" height="6" fill={on ? "#ff3b3b" : "#3b7bff"} stroke="#0b0b0b" strokeWidth="1.2" />;
    case "officer":
      return <circle r="2.2" fill={on ? "#3b7bff" : "#ff3b3b"} stroke="#0b0b0b" strokeWidth="0.9" />;
    case "health":
      return <path d="M-1.2 -3.4h2.4v2.2h2.2v2.4h-2.2v2.2h-2.4v-2.2h-2.2v-2.4h2.2Z" fill="#3ddc84" stroke="#0b0b0b" strokeWidth="0.8" />;
    case "armour":
      return <path d="M0 -3.6 3.2 -2.2 2.6 1.6 0 3.6 -2.6 1.6 -3.2 -2.2Z" fill="#4aa3ff" stroke="#0b0b0b" strokeWidth="0.8" />;
    case "cash":
      return <text y="3" textAnchor="middle" fontSize="8" fontWeight="900" fill="#9be15d" stroke="#0b0b0b" strokeWidth="1.6" paintOrder="stroke">$</text>;
    case "ammo":
      return <rect x="-2.6" y="-1.8" width="5.2" height="3.6" fill="#e0b04a" stroke="#0b0b0b" strokeWidth="0.8" />;
    case "clinic":
      return (
        <g>
          <circle r="4.6" fill="#f2f2f2" stroke="#0b0b0b" strokeWidth="1" />
          <text y="2.8" textAnchor="middle" fontSize="7.5" fontWeight="900" fill="#c4232d">H</text>
        </g>
      );
    case "precinct":
      return <path d="M0 -4.8 1.4 -1.5 4.8 -1.3 2.2 0.9 3 4.3 0 2.5 -3 4.3 -2.2 0.9 -4.8 -1.3 -1.4 -1.5Z" fill="#7fb2ff" stroke="#0b0b0b" strokeWidth="1" />;
    case "respray":
      return (
        <g>
          <circle r="4.6" fill="#ff7aa8" stroke="#0b0b0b" strokeWidth="1" />
          <rect x="-1.5" y="-2.2" width="3" height="4.6" rx="0.6" fill="#1b1b1b" />
        </g>
      );
    case "shop":
      return (
        <g>
          <circle r="4.6" fill="#e9e3d0" stroke="#0b0b0b" strokeWidth="1" />
          <path d="M-3 -0.6h4.8l1.2-1.2v2.4h-1.2l-0.6 2.4h-1.4l0.4-2.4h-3.2Z" fill="#1b1b1b" />
        </g>
      );
    case "rounds":
      return (
        <g>
          <circle r="4.6" fill="#ffcf5a" stroke="#0b0b0b" strokeWidth="1" />
          <path d="M-2.6 1.2c0-3 5.2-3 5.2 0v1h-5.2Z" fill="#8a4b1e" />
        </g>
      );
  }
}

/**
 * The city in plan, in world metres with z flipped to point up the page: the
 * bay, the streets, a sidewalk round every block and the blocks themselves.
 * Drawn inside a group that has already mirrored x, so west is on the left.
 */
function CityGround() {
  const { halfWidth, minZ, maxZ } = CITY_BOUNDS;
  return (
    <>
      <rect x={halfWidth} y={-maxZ - 200} width="400" height={maxZ - minZ + 400} fill="#5d8797" />
      <rect x={-halfWidth} y={-maxZ} width={2 * halfWidth} height={maxZ - minZ} fill="#57564c" />
      {CITY_BLOCKS.map((b) => (
        <rect
          key={"s" + b.x + "-" + b.z}
          x={b.x - b.width / 2 - 1.7}
          y={-b.z - b.depth / 2 - 1.7}
          width={b.width + 3.4}
          height={b.depth + 3.4}
          fill="#b4aa8a"
        />
      ))}
      {CITY_BLOCKS.map((b) => (
        <rect
          key={b.x + "-" + b.z}
          x={b.x - b.width / 2}
          y={-b.z - b.depth / 2}
          width={b.width}
          height={b.depth}
          fill={b.district === "downtown" ? "#d9dde0" : "#ede3c7"}
          stroke="#8b8a75"
          strokeWidth="1"
        />
      ))}
    </>
  );
}

/**
 * The whole city at a glance (the pause menu): every street, the places worth
 * knowing, the current destination and where Christopher is.
 */
export function CityMap({
  game,
  dest,
  blips = [],
}: {
  game: CityStoryLayer["game"];
  dest: { x: number; z: number } | null;
  blips?: Blip[];
}) {
  const { halfWidth, minZ, maxZ } = CITY_BOUNDS;
  const rig = game.interaction.driven?.physics;
  const p = rig ?? game.player.position;
  const yaw = rig?.yaw ?? game.player.yaw;
  const pad = 8;
  const keep: ReadonlySet<BlipKind> = new Set(["clinic", "precinct", "respray", "rounds", "shop", "police", "contact", "target", "raider"]);
  return (
    <svg
      className="city-full-map"
      viewBox={`${-halfWidth - pad} ${-maxZ - pad} ${2 * (halfWidth + pad)} ${maxZ - minZ + 2 * pad}`}
      role="img"
      aria-label="Map of San Fierro"
    >
      <g transform="scale(-1 1)">
        <CityGround />
      </g>
      {blips
        .filter((b) => keep.has(b.kind))
        .map((b, i) => (
          <g key={i} transform={`translate(${-b.x} ${-b.z}) scale(2.4)`} aria-label={b.label}>
            <BlipMark kind={b.kind} flash={0} letter={b.letter} color={b.color} />
          </g>
        ))}
      {dest && (
        <path
          aria-label="Destination"
          transform={`translate(${-dest.x} ${-dest.z}) scale(2.6)`}
          d="M0 -5 4 0 0 5 -4 0Z"
          fill="#ffca56"
          stroke="#34210b"
          strokeWidth="1.4"
        />
      )}
      <path
        aria-label="Christopher on the map"
        transform={`translate(${-p.x} ${-p.z}) rotate(${(-yaw * 180) / Math.PI}) scale(2.8)`}
        d="M0 -7 4.7 5 0 3 -4.7 5Z"
        fill="white"
        stroke="#161713"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {(
        [
          ["Bayview Ave", -AVENUE.bayview],
          ["Harbor Ave", 0],
          ["Market Ave", -AVENUE.market],
        ] as const
      ).map(([name, x]) => (
        <text
          key={name}
          transform={`translate(${x + 4} ${-maxZ + 70}) rotate(-90)`}
          fontSize="12"
          fontWeight="800"
          fill="#f3ecd8"
          stroke="#2b2a24"
          strokeWidth="2.5"
          paintOrder="stroke"
        >
          {name}
        </text>
      ))}
      <text x={-halfWidth - 40} y={(-maxZ - minZ) / 2} fontSize="16" fontWeight="800" fill="#d9eef3" textAnchor="middle" transform={`rotate(-90 ${-halfWidth - 40} ${(-maxZ - minZ) / 2})`}>
        THE BAY
      </text>
    </svg>
  );
}

export function CityRadar({
  game,
  dest,
  wagon,
  traffic,
  trafficLabel = "Target vehicle",
  blips = [],
  flash = 0,
}: {
  game: CityStoryLayer["game"];
  dest: { x: number; z: number } | null;
  wagon: { x: number; z: number };
  traffic?: { x: number; z: number } | null;
  trafficLabel?: string;
  blips?: Blip[];
  flash?: number;
}) {
  const rig = game.interaction.driven?.physics;
  const p = rig ?? game.player.position;
  const yaw = rig?.yaw ?? game.player.yaw;
  const dx = dest ? p.x - dest.x : 0,
    dy = dest ? p.z - dest.z : 0;
  const scale = Math.min(1, 44 / Math.max(1, Math.hypot(dx, dy)));
  return (
    <svg className="city-map" viewBox="-55 -55 110 110" role="img" aria-label="Harbor Avenue radar">
      <defs>
        <clipPath id="harbor-rim">
          <circle r="49" />
        </clipPath>
      </defs>
      <circle r="52" fill="#151511" stroke="#e4d1ad" strokeWidth="1.6" />
      <g clipPath="url(#harbor-rim)">
        <circle r="50" fill="#78885f" />
        <g transform={`translate(${p.x} ${p.z}) scale(-1 1)`}>
          <CityGround />
          {traffic && (
            <rect
              aria-label={trafficLabel}
              x={traffic.x - 2.5}
              y={-traffic.z - 3.5}
              width="5"
              height="7"
              rx="1"
              fill="#f7bd58"
              stroke="#291c0c"
            />
          )}
          <g transform={`translate(${wagon.x} ${-wagon.z})`}>
            <rect x="-2" y="-3" width="4" height="6" fill="#50bfb3" stroke="#143c38" />
          </g>
        </g>
        {blips.map((b, i) => {
          let bx = p.x - b.x,
            by = p.z - b.z;
          const d = Math.hypot(bx, by);
          if (d > 46) {
            if (!EDGE_BLIPS.has(b.kind)) return null;
            bx *= 44 / d;
            by *= 44 / d;
          }
          return (
            <g key={i} transform={`translate(${bx} ${by})`} aria-label={b.label}>
              <BlipMark kind={b.kind} flash={flash} letter={b.letter} color={b.color} />
            </g>
          );
        })}
        {dest && (
          <path
            aria-label="Destination"
            transform={`translate(${dx * scale} ${dy * scale})`}
            d="M0 -5 4 0 0 5 -4 0Z"
            fill="#ffca56"
            stroke="#34210b"
            strokeWidth="1.8"
          />
        )}
        <path
          aria-label="Christopher"
          data-world-z={p.z}
          transform={`rotate(${(-yaw * 180) / Math.PI})`}
          d="M0 -7 4.7 5 0 3 -4.7 5Z"
          fill="white"
          stroke="#161713"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </g>
      <text
        y="-42"
        x="0"
        textAnchor="middle"
        fill="#fff8e7"
        stroke="#151511"
        strokeWidth="3"
        paintOrder="stroke"
        fontWeight="900"
        fontSize="12"
      >
        N
      </text>
    </svg>
  );
}

function EquipmentIcon({ armed }: { armed: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 60 54"
      fill="#f9f4e3"
      stroke="#181914"
      strokeWidth="2.3"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {armed ? (
        <>
          <path d="M6 16 L51 15 54 18 51 24 31 24 28 30 21 31 18 43 9 40 14 24 6 23Z" />
          <path d="M23 24H29L26 28H22Z" fill="#43443d" />
          <path d="M9 19H49 M14 32l4 1 M13 36l4 1" fill="none" />
        </>
      ) : (
        <>
          <path d="m10 30 1-9 6-4 5 1 1-6 6-4 6 2 5-1 5 5 5 1 3 6-1 8-10 11-5 8-16-3-2-6Z" />
          <path
            d="m16 24 6 4 2-10m0 9 7 4 3-7-5-8m4 11 6 3 4-7-6-8m4 12 5 1 3-7m-29 11 6 5 8-3"
            fill="none"
          />
        </>
      )}
    </svg>
  );
}

export function CityInstruments({
  life,
  clock,
  active,
  canEquip = life.canEquip,
  onEquip = () => life.cycleWeapon(),
  refresh,
}: {
  life: CityLife;
  clock: string;
  active: boolean;
  canEquip?: boolean;
  onEquip?: () => void;
  refresh: () => void;
}) {
  const armed = life.weapon === "sidearm";
  const equipped = armed ? "Field sidearm" : "Unarmed";
  const hurt = life.elapsed - life.lastHurt < 0.35;
  return (
    <aside className="city-instruments" aria-label="Christopher's status">
      <button
        className="city-slot"
        aria-label={equipped + " — switch equipment"}
        title={equipped + " · Switch equipment (G)"}
        disabled={!active || !canEquip}
        onClick={() => {
          onEquip();
          refresh();
        }}
      >
        <EquipmentIcon armed={armed} />
        {armed && (
          <span aria-label="Ammunition">
            {life.sidearm.reserve}–{life.sidearm.ammo}
          </span>
        )}
      </button>
      <time aria-label="District time">{clock}</time>
      <meter
        className="city-armour"
        aria-label="Body armour"
        min="0"
        max="100"
        value={life.armour}
        title="Body armour"
        style={{ visibility: life.armour > 0 ? "visible" : "hidden" }}
      />
      <meter
        className={"city-health" + (hurt ? " hurt" : "")}
        aria-label="Christopher's health"
        min="0"
        max="100"
        value={life.health}
        title="Christopher's health"
      />
      <strong className="city-cash" aria-label={`Field funds: $${life.cash}`}>
        ${String(life.cash).padStart(7, "0")}
      </strong>
      <div
        className={"city-stars" + (life.searching ? " searching" : "")}
        role="img"
        aria-label={`Wanted level ${life.stars} of 6`}
      >
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={i < life.stars ? "lit" : ""}>
            ★
          </span>
        ))}
      </div>
    </aside>
  );
}

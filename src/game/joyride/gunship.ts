import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MAIN_ROTOR, TAIL_ROTOR } from "./rotors";

/**
 * Air One, built from lofted sections: a light police helicopter with a glass
 * nose, skids, a pod on each side and a searchlight under the chin. It is an
 * invented type. The nose points along +Z, like the cars.
 */
type Section = [z: number, y: number, halfWidth: number, halfHeight: number];
const HULL: Section[] = [
  [3.3, -0.36, 0.02, 0.02],
  [3.2, -0.35, 0.24, 0.19],
  [2.95, -0.29, 0.5, 0.42],
  [2.5, -0.17, 0.75, 0.68],
  [1.9, 0.0, 0.91, 0.92],
  [1.2, 0.09, 0.98, 1.03],
  [0.4, 0.12, 1.0, 1.07],
  [-0.5, 0.17, 0.96, 1.02],
  [-1.3, 0.32, 0.76, 0.82],
  [-2.0, 0.49, 0.48, 0.52],
  [-2.8, 0.59, 0.29, 0.33],
  [-4.3, 0.68, 0.21, 0.24],
  [-6.0, 0.8, 0.15, 0.17],
  [-6.2, 0.81, 0.02, 0.02],
];
const COWL: Section[] = [
  [0.95, 1.06, 0.1, 0.05],
  [0.6, 1.17, 0.4, 0.2],
  [0.0, 1.27, 0.52, 0.32],
  [-0.9, 1.24, 0.5, 0.32],
  [-1.7, 1.08, 0.36, 0.27],
  [-2.3, 0.9, 0.12, 0.1],
];

function loft(
  sections: Section[],
  sides: number,
  paint: (y: number, z: number, c: T.Color) => void,
  from = 0,
  to = Math.PI * 2,
  swell = 1,
): T.BufferGeometry {
  const position: number[] = [],
    color: number[] = [],
    index: number[] = [];
  const c = new T.Color();
  for (const [j, [z, y, w, h]] of sections.entries()) {
    for (let i = 0; i <= sides; i++) {
      const a = from + ((to - from) * i) / sides;
      // Slightly squared, as pressed panels are.
      const cx = Math.cos(a),
        cy = Math.sin(a);
      const k = (Math.abs(cx) ** 2.5 + Math.abs(cy) ** 2.5) ** (-1 / 2.5) * swell;
      const py = y + cy * k * h;
      position.push(cx * k * w, py, z);
      paint(py, z, c);
      color.push(c.r, c.g, c.b);
      if (!j || !i) continue;
      const v = position.length / 3 - 1,
        u = v - sides - 1;
      index.push(u - 1, v - 1, u, u, v - 1, v);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function tinted(g: T.BufferGeometry, hex: number): T.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  flat.deleteAttribute("uv");
  const c = new T.Color(hex);
  const rgb = new Float32Array(flat.attributes.position.count * 3);
  for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
  flat.setAttribute("color", new T.BufferAttribute(rgb, 3));
  return flat;
}

function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  hex: number,
  rx = 0,
) {
  return tinted(new T.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), hex);
}
function tube(points: [number, number, number][], r: number, hex: number) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
  return tinted(new T.TubeGeometry(curve, points.length * 5, r, 7), hex);
}
function rod(
  z0: number,
  z1: number,
  r0: number,
  r1: number,
  x: number,
  y: number,
  hex: number,
  sides = 14,
) {
  const g = new T.CylinderGeometry(r1, r0, z1 - z0, sides).rotateX(Math.PI / 2);
  return tinted(g.translate(x, y, (z0 + z1) / 2), hex);
}

function merged(parts: T.BufferGeometry[]): T.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const g = mergeGeometries(flat);
  for (const p of new Set([...parts, ...flat])) p.dispose();
  return g;
}

const NAVY = 0x101a2c,
  WHITE = 0xd9dcdc,
  DARK = 0x16181c,
  STEEL = 0x4b525c;

function sign(text: string): T.Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.font = "900 84px Arial, Helvetica, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#13213a";
  ctx.fillText(text, 256, 52);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** Blades too fast to see: a faint disc with darker arms that turn slowly through it. */
const discMaterial = () =>
  new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { turn: new T.Uniform(0), arms: new T.Uniform(3) },
    vertexShader: `varying vec2 at;
      void main(){at=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float turn,arms; varying vec2 at;
      void main(){
        float r=length(at);
        if(r>1.) discard;
        float a=atan(at.y,at.x)+turn;
        float arm=pow(.5+.5*cos(a*arms),9.);
        float k=(.075+.40*arm)*smoothstep(.04,.12,r)*(1.-smoothstep(.96,1.,r));
        gl_FragColor=vec4(mix(vec3(.02,.022,.028),vec3(.5,.36,.2),smoothstep(.93,.97,r)),k);
        #include <colorspace_fragment>
      }`,
  });

export function gunship(lite: boolean) {
  const root = new T.Group();
  root.name = "Air One";
  const owned: { dispose(): void }[] = [];
  const keep = <R extends { dispose(): void }>(r: R): R => (owned.push(r), r);
  const sides = lite ? 14 : 30;

  const paint = keep(
    new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.28, roughness: 0.34 }),
  );
  const metal = keep(
    new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.5 }),
  );
  const glass = keep(
    new T.MeshStandardMaterial({
      color: 0x0b1420,
      metalness: 0.35,
      roughness: 0.04,
      envMapIntensity: 1.9,
    }),
  );
  function mesh(g: T.BufferGeometry, m: T.Material, parent: T.Object3D = root) {
    const o = new T.Mesh(keep(g), m);
    o.castShadow = o.receiveShadow = !lite;
    parent.add(o);
    return o;
  }

  // Dark over white, split by a line that sweeps up the boom.
  const livery = (y: number, z: number, c: T.Color) => {
    const line = z > -1 ? 0.02 : 0.02 + (-1 - z) * 0.17;
    c.setHex(y > line + 0.07 ? NAVY : y > line - 0.02 ? 0xc9a227 : WHITE);
  };
  const body: T.BufferGeometry[] = [
    loft(HULL, sides, livery),
    loft(COWL, sides, (_, __, c) => c.setHex(NAVY)),
    // The fin, the tailplane and its end plates.
    box(0.08, 1.25, 0.62, 0, 1.34, -6.0, NAVY, -0.36),
    box(0.07, 0.6, 0.42, 0, 0.42, -6.05, WHITE, 0.3),
    box(2.1, 0.06, 0.42, 0, 0.74, -4.9, WHITE),
    box(0.05, 0.5, 0.5, 1.05, 0.78, -4.95, NAVY),
    box(0.05, 0.5, 0.5, -1.05, 0.78, -4.95, NAVY),
  ];
  mesh(merged(body), paint);

  // Glazing: the same sections, a finger's width proud, above the belt line.
  const front = HULL.slice(1, 6).map(([z, y, w, h]): Section => [z, y, w, h]);
  const black = (_: number, __: number, c: T.Color) => c.setHex(0xffffff);
  const panes = [
    loft(front, Math.ceil(sides / 2), black, 0.06, Math.PI / 2 - 0.05, 1.012),
    loft(front, Math.ceil(sides / 2), black, Math.PI / 2 + 0.05, Math.PI - 0.06, 1.012),
  ];
  const door: Section[] = [
    [1.02, 0.1, 0.985, 1.04],
    [0.4, 0.12, 1.0, 1.07],
    [-0.42, 0.165, 0.965, 1.025],
  ];
  panes.push(
    loft(door, 5, black, 0.16, 0.86, 1.012),
    loft(door, 5, black, Math.PI - 0.86, Math.PI - 0.16, 1.012),
  );
  mesh(merged(panes), glass);

  const parts: T.BufferGeometry[] = [
    // Mast, hub and exhaust.
    tinted(new T.CylinderGeometry(0.09, 0.13, 0.62, 10).translate(0, 1.76, -0.25), STEEL),
    tinted(new T.CylinderGeometry(0.2, 0.24, 0.16, 12).translate(0, 2.02, -0.25), DARK),
    tinted(
      new T.CylinderGeometry(0.16, 0.2, 0.7, 12, 1, true)
        .rotateX(Math.PI / 2 - 0.35)
        .translate(0.2, 1.36, -1.95),
      0x2a2420,
    ),
    // A camera ball and the searchlight's housing.
    tinted(new T.SphereGeometry(0.2, 12, 9).translate(-0.34, -1.12, 1.75), DARK),
    tinted(
      new T.CylinderGeometry(0.19, 0.15, 0.36, 14).rotateX(1.2).translate(0.34, -1.12, 1.9),
      DARK,
    ),
    // Stub wings.
    box(2.5, 0.07, 0.42, 0, -0.42, 0.1, STEEL),
  ];
  for (const x of [-1, 1]) {
    parts.push(
      tube(
        [
          [x * 1.04, -1.18, 2.35],
          [x * 1.04, -1.42, 1.95],
          [x * 1.04, -1.47, 1.2],
          [x * 1.04, -1.47, -0.4],
          [x * 1.04, -1.47, -1.6],
        ],
        0.05,
        DARK,
      ),
    );
    for (const z of [1.05, -0.85])
      parts.push(
        tube(
          [
            [x * 0.35, -0.85, z],
            [x * 0.8, -1.02, z],
            [x * 1.04, -1.45, z],
          ],
          0.042,
          STEEL,
        ),
      );
    // A pod: a drum with a dark face and four tubes.
    parts.push(rod(-0.62, 0.62, 0.19, 0.21, x * 1.25, -0.6, 0x3a424c));
    parts.push(rod(0.62, 0.66, 0.2, 0.17, x * 1.25, -0.6, DARK));
    for (const [dx, dy] of [
      [0.08, 0.08],
      [-0.08, 0.08],
      [0.08, -0.08],
      [-0.08, -0.08],
    ])
      parts.push(rod(0.62, 0.7, 0.055, 0.055, x * 1.25 + dx, -0.6 + dy, 0x050506, 8));
  }
  mesh(merged(parts), metal);

  const lettering = sign("POLICE");
  if (lettering) {
    keep(lettering);
    const ink = keep(
      new T.MeshStandardMaterial({
        map: lettering,
        transparent: true,
        depthWrite: false,
        roughness: 0.4,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    const plate = keep(new T.PlaneGeometry(1.7, 0.32));
    for (const x of [-1, 1]) {
      const o = new T.Mesh(plate, ink);
      o.position.set(x * 1.012, -0.36, -0.15);
      o.rotation.y = (x * Math.PI) / 2;
      root.add(o);
    }
  }

  // The rotors: real blades for the silhouette, discs for the speed.
  const rotor = new T.Group();
  rotor.position.set(...MAIN_ROTOR.hub);
  root.add(rotor);
  const blades: T.BufferGeometry[] = [];
  for (let i = 0; i < MAIN_ROTOR.blades; i++)
    blades.push(
      tinted(
        new T.BoxGeometry(0.27, 0.035, 5.1)
          .rotateZ(0.09)
          .translate(0, 0, 2.75)
          .rotateY((i * 2 * Math.PI) / MAIN_ROTOR.blades),
        0x24262b,
      ),
    );
  const whirl = mesh(merged(blades), metal, rotor);
  const disc = new T.Mesh(
    keep(new T.PlaneGeometry(10.6, 10.6).rotateX(-Math.PI / 2)),
    keep(discMaterial()),
  );
  disc.position.copy(rotor.position);
  disc.renderOrder = 107;
  root.add(disc);
  const tail = new T.Group();
  tail.position.set(...TAIL_ROTOR.hub);
  root.add(tail);
  mesh(
    merged([
      tinted(new T.BoxGeometry(0.03, 1.8, 0.13), 0x24262b),
      tinted(new T.CylinderGeometry(0.06, 0.06, 0.3, 8).rotateZ(Math.PI / 2), STEEL),
    ]),
    metal,
    tail,
  );
  const fan = new T.Mesh(
    keep(new T.PlaneGeometry(1.86, 1.86).rotateY(Math.PI / 2)),
    keep(discMaterial()),
  );
  fan.material.uniforms.arms.value = TAIL_ROTOR.blades;
  fan.position.copy(tail.position);
  fan.renderOrder = 107;
  root.add(fan);

  const bulb = keep(new T.SphereGeometry(0.07, 8, 6));
  const lamp = (hex: number, x: number, y: number, z: number, scale = 1) => {
    const o = new T.Mesh(bulb, keep(new T.MeshBasicMaterial({ color: hex })));
    o.position.set(x, y, z);
    o.scale.setScalar(scale);
    root.add(o);
    return o;
  };
  // Port red, starboard green, as on any aircraft. The nose is +Z, so starboard is -X.
  lamp(0xff2020, 1.08, 0.78, -4.7);
  lamp(0x20ff60, -1.08, 0.78, -4.7);
  const beacon = lamp(0xff1a1a, 0, -1.02, -0.6, 1.5);
  const strobe = lamp(0xffffff, 0, 1.98, -6.28, 1.1);
  const search = lamp(0xf2f8ff, 0.34, -1.2, 2.06, 2.1);

  return {
    root,
    /** Where the searchlight leaves, in the helicopter's own frame. */
    chin: new T.Vector3(0.34, -1.2, 2.1),
    update(time: number, flashing: boolean, reduced: boolean) {
      const speed = reduced ? 0 : time;
      rotor.rotation.y = speed * MAIN_ROTOR.speed;
      whirl.visible = true;
      tail.rotation.x = speed * TAIL_ROTOR.speed;
      disc.material.uniforms.turn.value = -speed * 7;
      fan.material.uniforms.turn.value = speed * 9;
      const red = !flashing || time % 1.1 < 0.16;
      beacon.material.color.setRGB(red ? 7 : 0.22, red ? 0.35 : 0.01, red ? 0.25 : 0.01);
      const white = flashing && (time + 0.4) % 1.3 < 0.06 ? 9 : flashing ? 0.1 : 1.2;
      strobe.material.color.setScalar(white);
      search.material.color.setRGB(6, 7, 8);
      return { beacon: red, strobe: white > 2 };
    },
    dispose() {
      root.removeFromParent();
      for (const r of owned) r.dispose();
    },
  };
}

/** A stubby round with four fins, much bigger than life so it reads at speed. */
export function rocket(): T.BufferGeometry {
  const fin = (turn: number) =>
    tinted(new T.BoxGeometry(0.02, 0.46, 0.3).translate(0, 0, -0.78).rotateZ(turn), 0x2d3138);
  return merged([
    rod(-0.95, 0.72, 0.095, 0.095, 0, 0, 0xcfd2cf, 12),
    rod(0.72, 0.8, 0.095, 0.095, 0, 0, 0xb8341f, 12),
    rod(0.8, 1.1, 0.095, 0.02, 0, 0, 0x2a2d31, 12),
    rod(-1.02, -0.95, 0.07, 0.09, 0, 0, 0x1a1a1c, 12),
    fin(Math.PI / 4),
    fin(-Math.PI / 4),
  ]);
}

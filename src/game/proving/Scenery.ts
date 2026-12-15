import * as T from "three";
import { SECTIONS, point, RAMPS, rampY, type Course, type Obstacle } from "./Course";

function canvasMap(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext("2d")!);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
const hash = (i: number) => {
  const a = Math.sin(i * 439.91 + 37) * 15347.3;
  return a - Math.floor(a);
};
function grit() {
  const t = canvasMap(512, 512, (g) => {
    g.fillStyle = "#818184";
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 62000; i++) {
      g.fillStyle = i % 2 ? "#1514163d" : "#ede7d332";
      g.fillRect(hash(i) * 512, hash(i + 73000) * 512, 1 + hash(i + 10) * 2, 1);
    }
    for (let i = 0; i < 90; i++) {
      g.fillStyle = "#1615190c";
      g.fillRect(hash(i) * 512, hash(i * 8) * 512, hash(i + 18) * 8, hash(i + 21) * 105);
    }
  });
  t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}

type Stamp = { matrix: T.Matrix4; color: T.Color; prop?: Obstacle };
type Row = [number, number, number];
const steel = "#adb4b6",
  yellow = "#ffba31",
  ivory = "#f1ecda",
  dark = "#23303b",
  red = "#c14e31";
export class Scenery {
  readonly root = new T.Group();
  private readonly parts = new Map<
    Obstacle,
    { mesh: T.InstancedMesh; index: number; matrix: T.Matrix4 }[]
  >();
  private readonly removed = new Set<Obstacle>();
  private readonly sky: T.Mesh;
  private readonly sea: T.ShaderMaterial;
  private readonly sun = new T.DirectionalLight("#ffe4bf", 2.35);
  constructor(course: Course) {
    const root = this.root;
    this.sky = new T.Mesh(
      new T.SphereGeometry(180, 32, 24),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        vertexShader: `varying vec3 v;
      void main(){v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z=gl_Position.w;}`,
        fragmentShader: `varying vec3 v;
      void main(){
        vec3 d=normalize(v);float h=clamp(d.y,0.,1.);
        vec3 color=mix(vec3(1.,.78,.51),vec3(.22,.57,.84),smoothstep(-.035,.22,h));
        color=mix(color,vec3(.055,.23,.56),smoothstep(.1,.77,h));
        float a=distance(d,normalize(vec3(.63,.21,1.)));
        color+=vec3(1.,.66,.26)*(.55*exp(-4.*a)+.45*exp(-13.*a)+1.8*(1.-smoothstep(.035,.04,a)));
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
      }),
    );

    this.sea = new T.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: `varying vec3 v;
      void main(){v=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);}`,
      fragmentShader: `varying vec3 v; uniform float time;
      void main(){
        vec2 p=v.xz;vec3 d=normalize(v-cameraPosition);
        float r=sin(3.3*p.x+.55*p.y+sin(1.4*p.y+time)+time)+sin(1.53*p.x+.08*p.y-time);
        float glow=pow(max(0.,dot(normalize(d.xz),normalize(vec2(.63,1.)))),30.);
        vec3 color=mix(vec3(.014,.23,.29),vec3(.15,.51,.58),r*.14+.4);
        color+=vec3(.89,.6,.24)*glow*(.35+smoothstep(.9,1.7,r));
        gl_FragColor=vec4(mix(color,vec3(.92,.78,.61),smoothstep(120.,740.,length(v-cameraPosition))),1.);
        #include <colorspace_fragment>
      }`,
    });
    this.sky.renderOrder = 2;
    const water = new T.Mesh(new T.PlaneGeometry(6000, 6000), this.sea);
    water.renderOrder = 1;
    water.rotation.x = -Math.PI / 2;
    water.position.y = -8;
    const sun = this.sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, {
      left: -26,
      right: 26,
      top: 26,
      bottom: -26,
      near: 1,
      far: 150,
    });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = 0.035;
    sun.shadow.bias = -0.0003;
    root.add(water, this.sky, sun, sun.target, new T.HemisphereLight("#e1f0ff", "#e4bf99", 2.02));
    const box = new T.BoxGeometry(),
      rock = new T.DodecahedronGeometry(0.61),
      tree = new T.ConeGeometry(0.6, 1, 7),
      cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 10),
      tyre = new T.TorusGeometry(0.42, 0.17, 6, 16);
    const stone = new T.MeshLambertMaterial({ flatShading: true });
    const pavement = new T.MeshLambertMaterial({ map: grit(), side: T.DoubleSide });
    const batches = new Map<T.BufferGeometry, Map<string, Stamp[]>>();
    const transform = new T.Object3D();
    function stamp(
      g: T.BufferGeometry,
      color: string,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      yaw = 0,
      pitch = 0,
      roll = 0,
      prop?: Obstacle,
    ) {
      if (!batches.has(g)) batches.set(g, new Map());
      const group = batches.get(g)!,
        key = Math.floor(x / 100) + "," + Math.floor(z / 100);
      if (!group.has(key)) group.set(key, []);
      transform.position.set(x, y, z);
      transform.scale.set(w, h, d);
      transform.rotation.set(pitch, yaw, roll, "YXZ");
      transform.updateMatrix();
      group.get(key)!.push({ matrix: transform.matrix.clone(), color: new T.Color(color), prop });
    }
    function block(
      color: string,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      yaw = 0,
      pitch = 0,
      roll = 0,
    ) {
      stamp(box, color, x, y, z, w, h, d, yaw, pitch, roll);
    }
    function sign(
      text: string,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      bg = dark,
      fg = ivory,
      yaw = 0,
    ) {
      const map = canvasMap(1024, 256, (g) => {
        g.fillStyle = bg;
        g.fillRect(0, 0, 1024, 256);
        g.strokeStyle = fg;
        g.lineWidth = 6;
        g.strokeRect(12, 12, 1000, 232);
        g.fillStyle = fg;
        g.font = "900 124px sans-serif";
        g.textAlign = "center";
        g.fillText(text, 512, 173, 928);
      });
      const mesh = new T.Mesh(
        new T.PlaneGeometry(w, h),
        new T.MeshBasicMaterial({ map, side: T.DoubleSide }),
      );
      mesh.rotation.y = yaw + Math.PI;
      mesh.position.set(x, y, z);
      root.add(mesh);
    }
    function pine(x: number, y: number, z: number, h: number, i: number) {
      stamp(cylinder, "#594535", x, y + h * 0.26, z, h * 0.05, h * 0.54, h * 0.05);
      const tint = ["#254e44", "#3a6041", "#52704a", "#284f42"][i % 4];
      stamp(tree, tint, x, y + h * 0.53, z, h * 0.4, h * 0.68, h * 0.4, i);
      stamp(tree, tint, x, y + h * 0.78, z, h * 0.3, h * 0.56, h * 0.3, i + 0.52);
    }
    const ribbon = (verts: Row[], uv: number[], material: T.Material) => {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(verts.flat(), 3));
      g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      const idx: number[] = [];
      for (let i = 2; i < verts.length; i += 2) idx.push(i - 2, i - 1, i, i, i - 1, i + 1);
      g.setIndex(idx);
      g.computeVertexNormals();
      const mesh = new T.Mesh(g, material);
      mesh.receiveShadow = true;
      root.add(mesh);
    };
    const bank = new T.MeshLambertMaterial({
      color: "#948466",
      flatShading: true,
      side: T.DoubleSide,
    });
    for (const [lo, hi, material] of [
      [-4.35, 4.35, pavement],
      [-8, -4.35, bank],
      [4.35, 8, bank],
      [-25, -8, bank],
      [8, 25, bank],
    ] as const) {
      for (let start = 0; start < SECTIONS.length; start += 32) {
        const verts: Row[] = [],
          uv: number[] = [];
        for (let i = start; i <= Math.min(SECTIONS.length, start + 32); i++) {
          const prev = SECTIONS[(i + SECTIONS.length - 1) % SECTIONS.length],
            r = SECTIONS[i % SECTIONS.length];
          const sin = (prev.sin + r.sin) / 2,
            cos = (prev.cos + r.cos) / 2;
          for (const x of [lo, hi]) {
            verts.push([
              r.x + cos * x,
              r.y - 0.75 * Math.max(0, Math.abs(x) - 8) - (material === bank ? 0.018 : 0),
              r.z - sin * x,
            ]);
            uv.push((x - lo) / 8.7, i * 0.65);
          }
        }
        ribbon(verts, uv, material);
      }
    }
    SECTIONS.forEach((r, i) => {
      const paint = (x: number, color: string, width: number, length = 6.08) => {
        const p = point(i * 6 + 3, x);
        block(color, p.x, p.y + 0.017, p.z, width, 0.014, length, p.yaw, -Math.atan(r.slope));
      };
      for (const side of [-1, 1]) {
        paint(0.115 * side, yellow, 0.095, i % 4 === 1 && side < 0 ? 3 : 6.08);
        if (!(i < 35 && side < 0)) paint(3.7 * side, ivory, 0.13);
        if (i % 2 === 0) paint(4 * side, ivory, 0.23, 0.45);
      }
      const p = point(i * 6, -15 - hash(i) * 7);
      if (!(p.x > -140 && p.z > -138 && p.z < 285)) {
        const h = 9 + hash(i) * 19;
        stamp(rock, i % 3 ? "#827463" : "#98846e", p.x, p.y + 2, p.z, 17, h, 17, i, 0.2);
        pine(p.x, p.y + h * 0.35, p.z, 7 + hash(i + 1) * 12, i);
        const q = point(i * 6, -48);
        stamp(rock, i % 2 ? "#657259" : "#616e57", q.x, q.y, q.z, 64, h * 3.5, 66, i);
      }
      if (i % 4 === 0 && i > 65) {
        const q = point(i * 6, 10);
        stamp(rock, "#927960", q.x, q.y - 5, q.z, 7, 9, 9, i);
        pine(q.x, q.y - 2, q.z, 6 + hash(i) * 9, i);
      }
      if (i % 32 === 0 && i > 58) {
        const q = point(i * 6, -5);
        sign(
          i > SECTIONS.length - 48 ? "RETURN  ↑" : i % 64 ? "SLOW" : "COAST  01",
          q.x,
          q.y + 2.6,
          q.z,
          3.4,
          1.05,
          yellow,
          dark,
          q.yaw,
        );
        block(steel, q.x, q.y + 1, q.z, 0.12, 2.1, 0.12);
      }
    });
    // Across the channel, a second headland, port skyline and signal station.
    for (let i = 0; i < 110; i++) {
      const x = 335 + hash(i) * 150,
        z = -480 + i * 13;
      stamp(rock, i % 2 ? "#728379" : "#647e78", x, -13, z, 165, 42 + hash(i + 9) * 113, 159, i);
      if (i < 42) block("#8a9ba0", x - 139, 6 + hash(i) * 9, z, 16, 39 + hash(i + 512) * 56, 18);
    }
    for (let i = 0; i < 85; i++) {
      const x = -121 - hash(i) * 12,
        z = -85 + i * 4;
      stamp(rock, "#786a5c", x - 32, -8, z, 43, 25 + hash(i) * 43, 45, i);
      stamp(rock, "#72734c", x - 6, -9, z, 19, 20 + hash(i) * 9, 24, i);
      pine(x, -1, z, 9 + hash(i) * 15, i);
    }
    for (const o of course.props) {
      const { x, y, z, yaw, w, h, d } = o;
      const part = (
        color: string,
        a: number,
        b: number,
        c: number,
        width: number,
        height: number,
        depth: number,
        geo: T.BufferGeometry = box,
      ) => {
        stamp(
          geo,
          color,
          x + a * Math.cos(yaw) + c * Math.sin(yaw),
          y + b,
          z - a * Math.sin(yaw) + c * Math.cos(yaw),
          width,
          height,
          depth,
          yaw,
          0,
          0,
          o,
        );
      };
      switch (o.kind) {
        case "steel":
          for (const dy of [0.56, 0.78]) part(steel, 0, dy, 0, w, 0.19, d);
          for (const dz of [-2.25, 0.75]) {
            part("#667279", 0, 0.5, dz, 0.14, 1, 0.13);
            part(yellow, 0, 0.82, dz, 0.25, 0.13, 0.19);
          }
          break;
        case "pole":
          part("#4b5960", 0, h * 0.5, 0, 0.18, h, 0.18, cylinder);
          part(dark, 0, 0.57, 0, 0.32, 1.14, 0.32, cylinder);
          part(yellow, 0, 0.94, 0, 0.33, 0.23, 0.33, cylinder);
          part(dark, x > 0 ? -0.66 : 0.66, h, 0, 1.6, 0.16, 0.37);
          part("#fff3ba", x > 0 ? -1.12 : 1.12, h - 0.1, 0, 0.72, 0.09, 0.32);
          break;
        case "tyres":
          for (let j = 0; j < 10; j++)
            for (let k = 0; k < 4; k++)
              stamp(
                tyre,
                j % 3 ? dark : ivory,
                x + j * 1.2 - 5.4,
                y + 0.17 + k * 0.34,
                z,
                1,
                1,
                1,
                0,
                Math.PI / 2,
              );
          break;
        case "rock":
          part("#827563", 0, h * 0.39, 0, w, h, d, rock);
          break;
        case "concrete":
          block(h > 30 ? red : "#b7ad96", x, y + h / 2, z, w, h, d);
          if (z === 93) {
            for (let j = 0; j < w; j++)
              for (const dy of [0, 1])
                block(
                  (j + dy) % 2 ? dark : yellow,
                  x - w / 2 + j + 0.5,
                  dy + 0.54,
                  z - 0.81,
                  1,
                  1,
                  0.035,
                );
            sign(x === -24 ? "01   /   IMPACT" : "02  /  OFFSET", x, h + 0.55, z - 0.9, w, 1.08);
          }
      }
    }

    // Twin towers with suspended deck, hanger cables and transverse braces.
    for (const z of [105, 272]) {
      for (const y of [7, 20, 32, 35]) block(red, 0, y, z, 14, 1.6, 2.6);
      for (const x of [-7, 7]) {
        block("#823b2a", x, 18, z - 1.52, 0.55, 36, 0.16);
        block("#c9b499", x, 0.9, z, 2.65, 1.8, 4.1);
      }
    }
    sign("V3   /   HEADLAND   01", 0, 7, 103.5, 11.6, 1.58);
    for (const x of [-6.8, 6.8]) {
      const cable = (z: number) =>
        z < 105
          ? 1 + ((z - 28) * 33) / 77
          : z > 272
            ? 34 - ((z - 272) * 33) / 77
            : 6 + 28 * ((z - 188.5) / 83.5) ** 2;
      for (let z = 28; z < 349; z += 3) {
        const y = cable(z),
          dy = cable(z + 3) - y;
        block(
          red,
          x,
          y + dy / 2,
          z + 1.5,
          0.29,
          0.29,
          Math.hypot(3, dy) + 0.1,
          0,
          -Math.atan2(dy, 3),
        );
        if (z % 2 === 0 && (x > 0 || z >= 216)) block("#893f35", x, y / 2, z, 0.1, y, 0.1);
      }
    }
    for (let i = 0; i < 16; i++) {
      for (let j = 0; j < 2; j++)
        block((i + j) % 2 ? dark : ivory, (i - 7.5) * 0.45, 0.038, j * 0.45, 0.45, 0.014, 0.45);
    }
    const apron = new T.Mesh(new T.PlaneGeometry(111, 284), pavement.clone());
    apron.material.map = pavement.map!.clone();
    apron.material.map.repeat.set(12, 32);
    apron.material.color.set("#dedacb");
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(-59.5, 0.005, 75);
    apron.receiveShadow = true;
    root.add(apron);
    for (const x of [-24, -36, -49, -61]) {
      const z = x === -61 ? 100 : -42;
      for (const side of [-1, 1])
        block(ivory, x + side * 3.6, 0.023, z + 62, 0.1, 0.018, x === -61 ? 77 : 132);
      for (let j = 0; j < 12; j++) {
        block(j % 2 ? ivory : yellow, x - 3, 0.025, z + j * 10, 1.15, 0.02, 0.25);
      }
      block(ivory, x, 0.024, z + 6, 7.2, 0.024, 0.36);
    }
    for (const r of RAMPS) {
      const verts: Row[] = [],
        uv: number[] = [];
      for (let j = 0; j <= 16; j++)
        for (const dx of [-3.5, 3.5]) {
          const t = j / 16;
          verts.push([r.x + dx, rampY(t * r.length, r) + 0.035, r.z + t * r.length]);
          uv.push(dx, t);
        }
      ribbon(
        verts,
        uv,
        new T.MeshStandardMaterial({
          color: r.length === 2 ? yellow : "#545966",
          side: T.DoubleSide,
        }),
      );
      if (r.h > 1)
        for (const dx of [-3.48, 3.48])
          for (let j = 1; j <= 26; j++) {
            const h = rampY(j * 0.5, r);
            block(
              j % 2 ? dark : yellow,
              r.x + dx,
              h * 0.5,
              r.z + j * 0.5 - 0.25,
              0.18,
              h + 0.1,
              0.5,
            );
          }
    }
    for (const radius of [10, 21, 30])
      for (let i = 0; i < 100; i++) {
        const a = (i * Math.PI) / 50;
        block(
          i % 2 || radius === 21 ? ivory : yellow,
          -77 + Math.sin(a) * radius,
          0.026,
          53 + Math.cos(a) * radius,
          radius * 0.063,
          0.018,
          0.27,
          a,
        );
      }
    for (let i = 0; i < 3; i++) {
      const x = -84 - i * 9;
      block("#3a5256", x, 2.2, 157.8, 7.7, 4.4, 0.5);
      for (let j = 0; j < 12; j++) block("#63767a", x, j * 0.35, 157.53, 7.7, 0.035, 0.1);
    }
    sign("VERS3DYNAMICS     /     RECOVERY", -93, 5.75, 157.35, 29, 2.05);
    // Distant cypress and painted low industrial dividers give the pad a horizon.
    for (let j = 0; j < 13; j++) {
      block(j % 2 ? ivory : red, -12 - j * 8, 0.65, 215.5, 7.9, 0.7, 0.3);
      pine(-16 - j * 8, -1, 222, 10 + hash(j) * 7, j);
    }
    for (const [g, groups] of batches)
      for (const list of groups.values()) {
        const mesh = new T.InstancedMesh(g, stone, list.length);
        list.forEach(({ matrix, color, prop }, index) => {
          mesh.setMatrixAt(index, matrix);
          mesh.setColorAt(index, color);
          if (prop && isFinite(prop.threshold)) {
            if (!this.parts.has(prop)) this.parts.set(prop, []);
            this.parts.get(prop)!.push({ mesh, index, matrix });
          }
        });
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        root.add(mesh);
        mesh.userData.radius = g === tree || g === rock ? 575 : 315;
      }
  }
  update(broken: Obstacle[], pos: T.Vector3, time: number) {
    this.sky.position.copy(pos);
    this.sun.position.set(pos.x + 38, pos.y + 42, pos.z + 28);
    this.sun.target.position.copy(pos);
    this.sea.uniforms.time.value = time;
    for (const mesh of this.root.children) {
      if (mesh instanceof T.InstancedMesh && mesh.boundingSphere) {
        const sphere = mesh.boundingSphere;
        mesh.visible =
          sphere.center.distanceToSquared(pos) < (mesh.userData.radius + sphere.radius) ** 2;
      }
    }
    if (broken.length === this.removed.size && broken.every((prop) => this.removed.has(prop)))
      return;
    for (const prop of [...this.removed, ...broken]) {
      for (const part of this.parts.get(prop) ?? []) {
        part.mesh.setMatrixAt(
          part.index,
          prop.collider.enabled ? part.matrix : new T.Matrix4().makeScale(0, 0, 0),
        );
        part.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.removed.clear();
    for (const p of broken) this.removed.add(p);
  }
  dispose() {
    this.sun.shadow.dispose();
    const used = new Set<T.Material>();
    this.root.traverse((o) => {
      if (o instanceof T.InstancedMesh) o.dispose();
      if (o instanceof T.Mesh) {
        o.geometry.dispose();
        used.add(o.material);
      }
    });
    for (const m of used) {
      if ("map" in m && m.map instanceof T.Texture) m.map.dispose();
      m.dispose();
    }
    this.root.removeFromParent();
  }
}

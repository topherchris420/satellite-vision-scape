import { dressPavement, roadFinish } from "../effects/RoadFinish";
import * as THREE from "three";
import { MeshBatcher } from "../core/MeshBatcher";
import { AVENUE, CITY_BLOCKS, CITY_BOUNDS, RAMPS, type CityBlock, type District } from "./buildCityWorld";

/** Original waterfront blocks. Frontage, sidewalk and collision use the same footprint. */
export function cityScenery(frontage: Record<number, string> = {}) {
  const root = new THREE.Group();
  // A dawn sky painted with vertex colours, independent of texture downloads.
  const skyGeometry = new THREE.SphereGeometry(333, 48, 24);
  const skyPosition = skyGeometry.getAttribute("position");
  const skyColors: number[] = [];
  const haze = new THREE.Color("#ffbf87"),
    high = new THREE.Color("#7795ac"),
    sun = new THREE.Color("#fff1c4");
  const color = new THREE.Color(),
    direction = new THREE.Vector3();
  const sunrise = new THREE.Vector3(-0.25, 0.16, 1).normalize();
  for (let i = 0; i < skyPosition.count; i++) {
    direction.fromBufferAttribute(skyPosition, i).normalize();
    color.copy(haze).lerp(high, Math.min(1, Math.max(0, direction.y) * 1.55));
    color.lerp(sun, Math.pow(Math.max(0, direction.dot(sunrise)), 34) * 0.98);
    skyColors.push(color.r, color.g, color.b);
  }
  skyGeometry.setAttribute("color", new THREE.Float32BufferAttribute(skyColors, 3));
  const skyMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  skyMat.onBeforeCompile = (shader) => {
    shader.uniforms.sunrise = { value: sunrise };
    shader.vertexShader = "varying vec3 skyRay;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nskyRay = position;",
    );
    shader.fragmentShader = "varying vec3 skyRay; uniform vec3 sunrise;\n" + shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float radius = length(normalize(skyRay)-sunrise);
      diffuseColor.rgb += vec3(1.,.64,.24)*(.45*exp(-radius*14.)+3.*(1.-smoothstep(.029,.033,radius)));`,
    );
  };
  const sky = new THREE.Mesh(skyGeometry, skyMat);
  sky.position.z = 108;
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  root.add(sky);
  // Soft contact at street level also works on devices without shadow maps.
  const shadeCanvas = document.createElement("canvas");
  shadeCanvas.width = 64;
  shadeCanvas.height = 64;
  const ctx = shadeCanvas.getContext("2d")!;
  const fade = ctx.createRadialGradient(32, 32, 3, 32, 32, 31);
  fade.addColorStop(0, "rgba(24,19,24,0.56)");
  fade.addColorStop(0.55, "rgba(24,19,24,0.37)");
  fade.addColorStop(1, "rgba(24,19,24,0)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  const shadeMap = new THREE.CanvasTexture(shadeCanvas);
  const shadeMaterial = new THREE.MeshBasicMaterial({
    map: shadeMap,
    transparent: true,
    depthWrite: false,
  });
  const shadeGeometry = new THREE.PlaneGeometry(1, 1);
  shadeGeometry.rotateX(-Math.PI / 2);
  function contactShadow(width: number, length: number) {
    const shade = new THREE.Mesh(shadeGeometry, shadeMaterial);
    shade.scale.set(width, 1, length);
    shade.position.y = 0.045;
    root.add(shade);
    return shade;
  }
  const batch = new MeshBatcher();
  const cube = new THREE.BoxGeometry();
  const colors = new Map<string, THREE.MeshStandardMaterial>();
  function material(color: string) {
    let m = colors.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
      colors.set(color, m);
    }
    return m;
  }
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    roll = 0,
  ) {
    batch.add(cube, material(color), [x, y, z], [0, 0, roll], [w, h, d]);
  }
  const labels: THREE.Sprite[] = [];
  function sign(name: string, x: number, z: number, color: string) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 80;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 512, 80);
    ctx.fillStyle = "#fff0ce";
    ctx.font = "bold 37px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(name, 256, 52);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map }));
    sprite.position.set(x, 4.3, z);
    sprite.scale.set(7.2, 1.12, 1);
    root.add(sprite);
    labels.push(sprite);
  }
  const PAINT: Record<District, string[]> = {
    core: ["#deb487", "#cc8873", "#9dada1", "#cbad75", "#b9a1a1"],
    downtown: ["#b9c2c9", "#c9b9a6", "#8fa3b0", "#d6cfc2", "#a7a29a"],
    warehouse: ["#a0866b", "#8c8f86", "#b5a48a", "#7e6f62"],
    residential: ["#e2c6a0", "#d39e86", "#b7c4ac", "#e8d8b8", "#c9a7a7"],
    market: ["#d8b48c", "#c48d72", "#a9b7aa", "#dcc48e"],
    dock: ["#8d9a9e", "#a68c76", "#7f8a7e"],
  };
  const SIGN: Record<District, string> = {
    core: "#154d48",
    downtown: "#24324a",
    warehouse: "#5b3a24",
    residential: "#3d5a3a",
    market: "#7a3b2a",
    dock: "#21485a",
  };
  /** Any block outside the core: a sidewalk all round, windows on every face, a shopfront on its avenue. */
  function cityBlock(b: CityBlock, i: number) {
    const palette = PAINT[b.district];
    const paint = palette[i % palette.length];
    const w = b.width,
      d = b.depth,
      h = b.height;
    box(b.x, h / 2, b.z, w, h, d, paint);
    box(b.x, h, b.z, w + 0.4, 0.4, d + 0.4, b.district === "downtown" ? "#5b6670" : "#785b52");
    box(b.x, 0.09, b.z, w + 3.4, 0.18, d + 3.4, "#c4b6a2");
    // Rooftop: plant rooms and, on the older buildings, a water tank.
    box(b.x - w * 0.2, h + 0.7, b.z + d * 0.15, Math.min(4, w * 0.3), 1.4, Math.min(4, d * 0.25), "#918980");
    if (b.district === "residential" || b.district === "warehouse")
      box(b.x + w * 0.25, h + 1.5, b.z - d * 0.2, 1.8, 3, 1.8, "#6d5a4a");
    const tall = h >= 14 && (b.district === "downtown" || b.district === "market");
    const glass = b.district === "downtown" ? "#5d7385" : "#646a70";
    // The four faces: [centre x, centre z, along x?, length, outward sign].
    const faces: [number, number, boolean, number, number][] = [
      [b.x + (w / 2) * b.face, b.z, false, d, b.face],
      [b.x - (w / 2) * b.face, b.z, false, d, -b.face],
      [b.x, b.z + d / 2, true, w, 1],
      [b.x, b.z - d / 2, true, w, -1],
    ];
    for (const [k, [fx, fz, alongX, length, out]] of faces.entries()) {
      const at = (along: number, y: number, depth: number, height: number, width: number, color: string) => {
        if (alongX) box(fx + along, y, fz + out * 0.04, width, height, depth, color);
        else box(fx + out * 0.04, y, fz + along, depth, height, width, color);
      };
      if (tall) {
        for (let y = 5; y < h - 1; y += 3.4) at(0, y, 0.12, 1.6, length - 1.4, glass);
      } else {
        const columns = Math.max(1, Math.floor((length - 2) / 3.4));
        for (let c = 0; c < columns; c++) {
          const along = (c - (columns - 1) / 2) * 3.4;
          for (let y = 4.8; y < h - 0.8; y += 2.9) at(along, y, 0.12, 1.35, 1.6, glass);
        }
      }
      // The street front: shop windows and an awning, or loading doors in the warehouse district.
      if (k === 0) {
        if (b.district === "warehouse" || b.district === "dock") {
          for (let along = -length / 2 + 4; along < length / 2 - 3; along += 6.5) at(along, 1.9, 0.14, 3.8, 4.2, "#6f6a60");
        } else {
          at(0, 1.55, 0.12, 2.4, length - 2, "#4d6264");
          if (alongX) box(fx, 3.2, fz + out * 0.45, length - 2, 0.38, 1.1, i % 3 ? "#884e3f" : "#316c67");
          else box(fx + out * 0.45, 3.2, fz, 1.1, 0.38, length - 2, i % 3 ? "#884e3f" : "#316c67");
        }
      }
    }
    if (b.frontage) sign(b.frontage, b.x + (w / 2 + 0.85) * b.face, b.z, SIGN[b.district]);
  }
  for (const [i, b] of CITY_BLOCKS.entries()) {
    if (b.district !== "core") {
      cityBlock(b, i);
      continue;
    }
    const side = Math.sign(b.x);
    const face = b.x - (side * b.width) / 2;
    const paint = ["#deb487", "#cc8873", "#9dada1", "#cbad75", "#b9a1a1"][i % 5];
    box(b.x, b.height / 2, b.z, b.width, b.height, b.depth, paint);
    box(b.x, b.height, b.z, b.width + 0.4, 0.4, b.depth + 0.4, "#785b52");
    box(b.x, b.height + 0.55, b.z - 4, 3, 1.1, 4, "#918980");
    box(face - side * 1.5, 0.09, b.z, 3.4, 0.18, 20, "#c4b6a2");
    box(face - side * 0.45, 3.2, b.z, 1.1, 0.38, 16, i % 3 ? "#884e3f" : "#316c67");
    for (const dz of [-6, -3, 0, 3, 6]) {
      box(face - side * 0.04, 1.55, b.z + dz, 0.12, 2.4, 2.45, "#4d6264");
      for (let y = 5; y < b.height - 0.5; y += 2.7) {
        box(face - side * 0.04, y, b.z + dz, 0.12, 1.42, 1.75, "#646a70");
        box(face - side * 0.15, y - 0.74, b.z + dz, 0.32, 0.14, 2.05, "#e2c5a5");
      }
    }
    const name = b.frontage || frontage[i];
    if (name)
      sign(
        name,
        face - side * 0.85,
        b.z,
        i === 3 ? "#813e23" : name.includes("CLINIC") ? "#9b2630" : name.includes("PRECINCT") ? "#1d3557" : "#154d48",
      );
  }
  // Vers3Dynamics' exterior bench and canopy sit beside the original lab frontage.
  box(-12.4, 2.65, 0, 2.3, 0.18, 7.2, "#244b45");
  for (const z of [-3.1, 3.1]) box(-11.5, 1.35, z, 0.17, 2.7, 0.17, "#464a3d");
  box(-12.6, 0.86, 0, 1.5, 0.14, 2.9, "#797b64");
  for (const z of [-1.1, 1.1]) box(-12.6, 0.45, z, 1.16, 0.84, 0.16, "#3b4237");
  box(-12.6, 1.09, -0.8, 0.64, 0.32, 0.72, "#232b25");
  box(-12.28, 1.15, -0.8, 0.015, 0.12, 0.44, "#91d4a5");
  box(-12.5, 0.97, 0.66, 0.88, 0.04, 0.88, "#b29a6b");
  const { halfWidth, minZ, maxZ } = CITY_BOUNDS;
  const detail = roadFinish();
  dressPavement(material("#57515a"), detail);
  box(0, -0.14, (minZ + maxZ) / 2, 2 * halfWidth, 0.28, maxZ - minZ, "#57515a");
  for (let z = minZ + 10; z < maxZ; z += 10) {
    box(0, 0.012, z, 0.14, 0.024, 4, "#e8c574");
    box(0.38, 0.012, z, 0.12, 0.024, 4, "#e8c574");
  }
  for (const z of [11, 88, 163, 231])
    for (let x = -9; x < 11; x += 2) box(x, 0.018, z, 1.1, 0.03, 3.1, "#c9c3b5");
  // Bayview and Market: a double yellow line down the middle, crossings at the plazas and the big cross streets.
  for (const c of [AVENUE.bayview, AVENUE.market]) {
    for (let z = minZ + 14; z < maxZ - 14; z += 10) {
      box(c - 0.19, 0.012, z, 0.12, 0.024, 4, "#e8c574");
      box(c + 0.19, 0.012, z, 0.12, 0.024, 4, "#e8c574");
    }
    for (const z of [-93, -19, 243.5, 325])
      for (let x = c - 8; x < c + 9; x += 2) box(x, 0.018, z, 1.1, 0.03, 3.1, "#c9c3b5");
  }
  // The city's edge: a wall inland (east) and at the ends, a low seawall and railing on the bay (west).
  box(-halfWidth, 1.5, (minZ + maxZ) / 2, 1, 3, maxZ - minZ, "#a58e82");
  for (const z of [minZ, maxZ]) box(0, 1.5, z, 2 * halfWidth, 3, 1, "#a58e82");
  box(halfWidth, 0.55, (minZ + maxZ) / 2, 1, 1.1, maxZ - minZ, "#9c9488");
  box(halfWidth, 1.32, (minZ + maxZ) / 2, 0.12, 0.08, maxZ - minZ, "#3e4447");
  for (let z = minZ + 2; z < maxZ; z += 3) box(halfWidth, 1.2, z, 0.07, 0.36, 0.07, "#3e4447");
  // Benches and lamps along the promenade.
  for (let z = minZ + 20; z < maxZ - 10; z += 24) {
    box(halfWidth - 1.6, 0.45, z, 0.5, 0.12, 1.8, "#7a5e44");
    box(halfWidth - 1.9, 0.75, z, 0.08, 0.5, 1.8, "#7a5e44");
    box(halfWidth - 0.9, 2.2, z + 12, 0.12, 4.4, 0.12, "#3e4447");
    box(halfWidth - 1.2, 4.4, z + 12, 0.7, 0.12, 0.25, "#f2e3b5");
  }
  // Stunt ramps: a timber wedge with a striped lip, the same shape as the ground under it.
  const rampMaterial = new THREE.MeshStandardMaterial({ color: "#9a7a52", roughness: 0.85 });
  const lipMaterial = new THREE.MeshStandardMaterial({ color: "#e8b830", roughness: 0.6 });
  const ramps: THREE.BufferGeometry[] = [];
  for (const r of RAMPS) {
    const w = r.width / 2,
      L = r.length,
      B = r.length + r.back,
      H = r.height;
    // A triangular prism along +Z, then turned to the ramp's heading.
    const p = [
      [-w, 0, 0], [w, 0, 0], [w, H, L], [-w, H, L], [-w, 0, B], [w, 0, B],
    ];
    const tri = (a: number, b: number, c: number) => [...p[a], ...p[b], ...p[c]];
    const verts = [
      ...tri(0, 2, 1), ...tri(0, 3, 2), // run-up face
      ...tri(3, 4, 5), ...tri(3, 5, 2), // back face
      ...tri(0, 4, 3), ...tri(1, 2, 5), // sides
      ...tri(0, 1, 5), ...tri(0, 5, 4), // underside
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    g.computeVertexNormals();
    ramps.push(g);
    const mesh = new THREE.Mesh(g, rampMaterial);
    mesh.position.set(r.x, 0.02, r.z);
    mesh.rotation.y = r.yaw;
    root.add(mesh);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(r.width + 0.04, 0.08, 0.5), lipMaterial);
    ramps.push(lip.geometry);
    lip.position.set(r.x + Math.sin(r.yaw) * (L - 0.25), H - 0.02, r.z + Math.cos(r.yaw) * (L - 0.25));
    lip.rotation.set(Math.atan2(H, L), r.yaw, 0, "YXZ");
    lip.rotation.x = -Math.atan2(H, L);
    root.add(lip);
  }
  // Art-deco towers on the hills beyond the city's edges (the bay is to the west).
  for (let i = 0; i < 26; i++) {
    const h = 14 + ((i * 19) % 41),
      x = (i - 15) * 13;
    for (const z of [maxZ + 62, minZ - 62]) {
      box(x, h / 2 - 3, z, 10 + (i % 6), h, 12, "#a79399");
      if (i % 3 === 0) box(x, h - 1, z, 6, 6, 7, "#aa949a");
    }
  }
  for (let z = minZ - 40; z < maxZ + 40; z += 15) {
    const h = 12 + ((Math.abs(z) * 7) % 37);
    box(-halfWidth - 55 - (Math.abs(z) % 3) * 8, h / 2 - 3, z, 12, h, 11, "#a79399");
  }
  const trunk = new THREE.CylinderGeometry(0.16, 0.28, 1, 7);
  // A folded fan blade with a raised midrib and a tapered, drooping tip.
  const leaf = new THREE.BufferGeometry();
  leaf.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        0, 0, 0, -0.32, 0.12, 0.68, 0, 0.28, 0.7, 0.32, 0.12, 0.68, -0.23, -0.2, 1.34, 0, -0.08,
        1.32, 0.23, -0.2, 1.34, 0, -0.55, 1.82,
      ],
      3,
    ),
  );
  leaf.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 5, 2, 5, 3, 3, 5, 6, 4, 7, 5, 5, 7, 6]);
  leaf.computeVertexNormals();
  for (const tone of ["#526a54", "#687853"]) material(tone).side = THREE.DoubleSide;
  function palm(x: number, z: number, side: number, i: number) {
    const h = 6 + (i % 3);
    batch.add(trunk, material("#826958"), [x, h / 2, z], [0, 0, side * 0.035], [1, h, 1]);
    for (let j = 0; j < 7; j++) {
      const angle = (2 * Math.PI * j) / 7 + i;
      batch.add(
        leaf,
        material(j % 2 ? "#526a54" : "#687853"),
        [x - side * 0.035 * h * 0.5, h - 0.1, z],
        [0, angle, 0],
        [1.35, 1.4, 1.65],
      );
    }
  }
  for (const side of [-1, 1])
    for (let i = 0; i < 9; i++) palm(side * 11.5, 12 + i * 26, side, i);
  // Harbor Avenue carries on beyond the plazas; Bayview and Market have palms all along.
  const clear = (z: number, mouths: number[]) => mouths.every((m) => Math.abs(z - m) > 9);
  for (const side of [-1, 1]) {
    for (let z = -146; z < -40; z += 26) palm(side * 11.5, z, side, Math.round(z));
    for (let z = 266; z < 386; z += 26) palm(side * 11.5, z, side, Math.round(z));
    for (const c of [AVENUE.bayview, AVENUE.market])
      for (let z = -150; z < 388; z += 30)
        if (clear(z, [-129, -93, -57.25, -19, 36.5, 86.5, 136.5, 186.5, 243.5, 285.75, 325, 361]))
          palm(c + side * 9.3, z, side, Math.round(z + c));
  }
  const geometries = batch.build(root, { castShadow: false, receiveShadow: false });
  const waterGeometry = new THREE.PlaneGeometry(700, maxZ - minZ + 600);
  waterGeometry.rotateX(-Math.PI / 2);
  const waterMaterial = new THREE.MeshStandardMaterial({ color: "#5d8797", roughness: 0.35, metalness: 0.1 });
  const water = new THREE.Mesh(waterGeometry, waterMaterial);
  water.position.set(halfWidth + 0.5 + 350, -0.9, (minZ + maxZ) / 2);
  root.add(water);
  cube.dispose();
  trunk.dispose();
  leaf.dispose();
  return {
    root,
    /** The dawn sky: keep it centred on the camera so the far districts never reach its edge. */
    sky,
    contactShadow,
    dispose() {
      detail.dispose();
      shadeGeometry.dispose();
      shadeMaterial.dispose();
      waterGeometry.dispose();
      waterMaterial.dispose();
      for (const g of ramps) g.dispose();
      rampMaterial.dispose();
      lipMaterial.dispose();
      shadeMap.dispose();
      skyGeometry.dispose();
      skyMat.dispose();
      for (const g of geometries) g.dispose();
      for (const m of colors.values()) m.dispose();
      for (const s of labels) {
        s.material.map?.dispose();
        s.material.dispose();
      }
      root.removeFromParent();
    },
  };
}

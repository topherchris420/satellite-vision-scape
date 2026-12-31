import * as T from "three";
import { GROUND_HAZE, SUN } from "./sunset";
import { heading, path } from "./course";
import { subsurface } from "../effects/Subsurface";

export type Point = [number, number, number];
type Tint = T.ColorRepresentation;
type Surface = "solid" | "lit" | "panel" | "shade";

/**
 * A clear evening in the desert: what stands tall keeps its outline a long way
 * off, while the ground under it is already lost in the haze.
 */
const clearAir = (mat: T.Material) => {
  const before = mat.onBeforeCompile,
    key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, gl) => {
    before.call(mat, shader, gl);
    shader.vertexShader =
      "varying float siteHeight;\n" +
      shader.vertexShader.replace(
        "#include <fog_vertex>",
        "#include <fog_vertex>\nsiteHeight=position.y;",
      );
    shader.fragmentShader =
      "varying float siteHeight;\n" +
      GROUND_HAZE +
      "\n" +
      shader.fragmentShader.replace(
        "#include <fog_fragment>",
        `#ifdef USE_FOG
        float thin=fogDensity*.5*vFogDepth;
        float upper=min(.8,1.-exp(-thin*thin));
        float veil=mix(groundHaze(vFogDepth,fogDensity),upper,smoothstep(.10,.65,siteHeight));
        gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,veil);
      #endif`,
      );
  };
  mat.customProgramCacheKey = () => key() + "|clear";
  return mat;
};

const panelMaterial = (full: boolean) => {
  // Use barycentric edge distances rather than drawing a second wire mesh.
  // Fade the seams once the panels are less than a few pixels across.
  const mat = full
    ? new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.46 })
    : new T.MeshLambertMaterial({ vertexColors: true });
  const night = { value: 0 };
  mat.userData.night = night;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.night = night;
    shader.vertexShader =
      "attribute vec3 tri;varying vec3 panel;varying float up;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\npanel=tri;up=position.y;",
      );
    shader.fragmentShader =
      "varying vec3 panel;varying float up;uniform float night;\n" +
      shader.fragmentShader
        // Floodlights at the foot of each dome come up as the sun goes down.
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.86,.66)*night*(.035+.30*exp(-up*.13));`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        vec3 g = max(fwidth(panel),vec3(.0001));
        vec3 a = smoothstep(vec3(0.0),g*.72,panel);
        float seam = 1.-min(a.x,min(a.y,a.z));
        diffuseColor.rgb *= 1.0-.23*seam*(1.-smoothstep(.07,.32,max(g.x,max(g.y,g.z))));`,
        );
  };
  // A radome is a skin stretched thin enough to let a signal through. Low sun
  // gets through it too.
  return clearAir(
    full ? subsurface(mat, { tint: [1, 0.72, 0.5], wrap: 0.3, through: 0.3, focus: 3 }) : mat,
  );
};

/**
 * Concrete, painted steel and rock share one batch and one colour each. Lay
 * the road's relief tile over them from three sides for grain, roughness and
 * grime in the joints, with streaks where rain has run down the walls.
 */
export function weathered(relief: T.Texture, look: T.MeshStandardMaterialParameters = {}) {
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.8,
    metalness: 0.1,
    ...look,
  });
  const wet = { value: 0 };
  mat.userData.wet = wet;
  mat.customProgramCacheKey = () => "joyride-weathered";
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.wearMap = { value: relief };
    shader.uniforms.wet = wet;
    shader.vertexShader =
      "varying vec3 vPlace,vFace;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvPlace=(modelMatrix*vec4(transformed,1.)).xyz;vFace=objectNormal;",
      );
    shader.fragmentShader =
      "varying vec3 vPlace,vFace;uniform sampler2D wearMap;uniform float wet;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          vec3 side=pow(abs(normalize(vFace)),vec3(5.)); side/=side.x+side.y+side.z;
          vec4 wearX=texture2D(wearMap,vPlace.zy/3.1),wearY=texture2D(wearMap,vPlace.xz/3.1),
               wearZ=texture2D(wearMap,vPlace.xy/3.1);
          vec4 wear=wearX*side.x+wearY*side.y+wearZ*side.z;
          float run=texture2D(wearMap,vec2((vPlace.x+vPlace.z)/2.3,vPlace.y/31.)).a*(1.-side.y);
          diffuseColor.rgb*=(.52+.84*wear.b)*(1.-.34*run)*(1.-.22*wet*side.y);`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          // Sand drinks the rain. Only what stands on it shines.
          float soil=side.y*step(vPlace.y,.1);
          roughnessFactor=clamp(.44+.6*wear.a-wet*(.18+.34*side.y)*(1.-soil)+.5*soil,.16,1.);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          normal=normalize(normal+mat3(viewMatrix)*.62*(
            side.x*vec3(0.,wearX.g-.5,wearX.r-.5)+side.y*vec3(wearY.r-.5,0.,wearY.g-.5)
            +side.z*vec3(wearZ.rg-.5,0.)));`,
        );
  };
  return mat;
}

/** With a relief tile the scenery is lit and textured in full. Without one it is plain. */
export function sceneryMaterials(relief: T.Texture | null = null) {
  const solid = () =>
    relief
      ? weathered(relief)
      : new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  return {
    solid: solid(),
    /** The same, for what is seen from a kilometre off. */
    tall: clearAir(solid()),
    lit: new T.MeshBasicMaterial({ vertexColors: true }),
    panel: panelMaterial(!!relief),
    shade: new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 localUV;
        void main(){
          localUV=uv;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `varying vec2 localUV;
        void main(){
          float d=length(localUV*2.-1.);
          float visibility=1.-smoothstep(26.,92.,1./gl_FragCoord.w);
          gl_FragColor=vec4(.016,.009,.028,.46*visibility*(1.-smoothstep(.21,1.,d)));
          #include <colorspace_fragment>
        }`,
    }),
    beacons: new T.ShaderMaterial({
      depthWrite: false,
      blending: T.AdditiveBlending,
      transparent: true,
      uniforms: { viewportHeight: new T.Uniform(540) },
      vertexShader: `
        attribute vec3 aCol;
        attribute float size;
        uniform float viewportHeight;
        varying vec3 lightColor;
        void main() {
          vec4 p=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*p;
          gl_PointSize=clamp(viewportHeight*size*projectionMatrix[1][1]/max(1.,-p.z),2.,100.);
          lightColor=aCol*(1.-smoothstep(68.,245.,-p.z));
        }`,
      fragmentShader: `
        varying vec3 lightColor;
        void main() {
          float d=length(gl_PointCoord*2.-1.);
          float a=1.-smoothstep(.0,1.,d);
          float h=pow(a,5.)*.63+1.1*(1.-smoothstep(.03,.13,d));
          gl_FragColor=vec4(lightColor*h,1.);
          #include <colorspace_fragment>
        }`,
    }),
  };
}
export type SceneryMaterials = ReturnType<typeof sceneryMaterials>;

export function primitives(lite: boolean) {
  const cylinders = new Map<string, T.CylinderGeometry>();
  const cube = new T.BoxGeometry();
  const panel = new T.IcosahedronGeometry(1, lite ? 3 : 5);
  const orb = new T.IcosahedronGeometry(1, 0);
  const quad = new T.PlaneGeometry();
  return {
    cube,
    orb,
    quad,
    panel,
    cylinder(sides: number, taper: number) {
      const n = lite && sides > 8 ? Math.ceil(sides * 0.63) : sides;
      const key = n + "_" + taper;
      let g = cylinders.get(key);
      if (!g) {
        g = new T.CylinderGeometry(taper, 1, 1, n);
        cylinders.set(key, g);
      }
      return g;
    },
    dispose() {
      for (const g of [cube, panel, orb, quad, ...cylinders.values()]) g.dispose();
    },
  };
}

const storage = () => ({
  p: [] as number[],
  n: [] as number[],
  c: [] as number[],
  extra: [] as number[],
  indices: [] as number[],
});

// Each chunk owns a single mesh per surface. A position relative to the
// current anchor is [right, height, forward], with distances in metres.
// With `sunlit` a shadow map draws the long shadows, so none are painted on.
export function sceneryBatch(parts: ReturnType<typeof primitives>, sunlit = false) {
  const surfaces = { solid: storage(), lit: storage(), panel: storage(), shade: storage() };
  const points: number[] = [],
    rgb: number[] = [],
    sizes: number[] = [];
  const anchor = new T.Vector3();
  const normal = new T.Matrix3(),
    transform = new T.Matrix4(),
    orient = new T.Quaternion();
  const up = new T.Vector3(0, 1, 0),
    pos = new T.Vector3(),
    n = new T.Vector3(),
    tint = new T.Color();
  const euler = new T.Euler();
  let yaw = 0,
    rightX = 1,
    rightZ = 0;
  /** Build at a place in the world, turned as three.js turns things. */
  function stand(x: number, z: number, turn = 0, y = 0) {
    anchor.set(x, y, z);
    yaw = turn;
    rightX = Math.cos(yaw);
    rightZ = -Math.sin(yaw);
  }
  /** Build at a place on the road, facing along it. */
  function site(s: number, x = 0) {
    const at = path(s, x);
    stand(at.x, at.z, -heading(s));
  }
  function local(x: number, y: number, z: number) {
    return new T.Vector3(
      anchor.x + x * rightX + z * rightZ,
      anchor.y + y,
      anchor.z + x * rightZ - z * rightX,
    );
  }
  function direction(v: T.Vector3) {
    return v.set(v.x * rightX + v.z * rightZ, v.y, v.x * rightZ - v.z * rightX);
  }
  function emit(
    g: T.BufferGeometry,
    center: T.Vector3,
    scale: T.Vector3,
    color: Tint,
    kind: Surface,
    ao: number,
  ) {
    const b = surfaces[kind],
      a = g.attributes,
      base = b.p.length / 3;
    transform.compose(center, orient, scale);
    normal.getNormalMatrix(transform);
    tint.set(color);
    for (let i = 0; i < a.position.count; i++) {
      pos.fromBufferAttribute(a.position, i).applyMatrix4(transform);
      b.p.push(pos.x, pos.y, pos.z);
      if (kind === "shade") {
        b.extra.push(a.uv.getX(i), a.uv.getY(i));
        continue;
      }
      if (kind !== "lit") {
        n.fromBufferAttribute(a.normal, i).applyMatrix3(normal).normalize();
        b.n.push(n.x, n.y, n.z);
      }
      const mul = 1 - ao * T.MathUtils.clamp(0.5 - a.position.getY(i), 0, 1);
      b.c.push(tint.r * mul, tint.g * mul, tint.b * mul);
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) b.indices.push(base + g.index.getX(i));
    } else {
      for (let i = 0; i < a.position.count; i++) b.indices.push(base + i);
    }
  }
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    col: Tint,
    lit = false,
    pitch = 0,
    turn = 0,
  ) {
    orient.setFromEuler(euler.set(pitch, yaw, 0, "YXZ"));
    if (turn) orient.multiply(new T.Quaternion().setFromAxisAngle(up, turn));
    emit(
      parts.cube,
      local(x, y, z),
      new T.Vector3(w, h, d),
      col,
      lit ? "lit" : "solid",
      lit ? 0 : 0.18,
    );
  }
  function rod(a: Point, b: Point, r: number, col: Tint, sides = 5, taper = 1, lit = false) {
    const start = local(...a),
      end = local(...b),
      axis = end.clone().sub(start);
    const len = axis.length();
    orient.setFromUnitVectors(up, axis.normalize());
    emit(
      parts.cylinder(sides, taper),
      start.lerp(end, 0.5),
      new T.Vector3(r, len, r),
      col,
      lit ? "lit" : "solid",
      0.18,
    );
  }
  function post(
    x: number,
    z: number,
    y: number,
    h: number,
    r: number,
    col: Tint,
    sides = 12,
    taper = 1,
    lit = false,
  ) {
    rod([x, y, z], [x, y + h, z], r, col, sides, taper, lit);
  }
  function rock(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    col: Tint,
    lit = false,
  ) {
    orient.setFromEuler(euler.set(0.12, yaw + x * 0.8 + z, 0.22));
    emit(parts.orb, local(x, y, z), new T.Vector3(w, h, d), col, lit ? "lit" : "solid", 0.36);
  }
  function contact(x: number, z: number, w: number, d: number) {
    orient.setFromEuler(euler.set(-Math.PI / 2, yaw, 0, "YXZ"));
    emit(parts.quad, local(x, 0.008, z), new T.Vector3(w, d, 1), 0, "shade", 0);
  }
  // Project the endpoints once at scene construction. The soft-edged
  // strips share the contact-shadow batch, even on the lightweight path.
  function castStrip(a: Point, b: Point, width: number) {
    if (sunlit) return;
    const start = local(...a).addScaledVector(SUN, -a[1] / SUN.y);
    const end = local(...b).addScaledVector(SUN, -b[1] / SUN.y);
    const dx = end.x - start.x,
      dz = end.z - start.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.01) return;
    const center = start.lerp(end, 0.5);
    center.y = 0.009;
    orient.setFromEuler(euler.set(-Math.PI / 2, Math.atan2(dx, dz), 0, "YXZ"));
    emit(parts.quad, center, new T.Vector3(width, length * 1.25, 1), 0, "shade", 0);
  }
  function pin(x: number, y: number, z: number, color: Tint, scale = 1) {
    const w = local(x, y, z);
    points.push(w.x, w.y, w.z);
    tint.set(color);
    rgb.push(tint.r, tint.g, tint.b);
    sizes.push(scale);
  }
  function triangle(a: Point, b: Point, c: Point, color: Tint) {
    const buf = surfaces.solid;
    const p = local(...a),
      q = local(...b),
      r = local(...c);
    T.Triangle.getNormal(p, q, r, n);
    tint.set(color);
    for (const v of [p, q, r]) {
      buf.indices.push(buf.p.length / 3);
      buf.p.push(v.x, v.y, v.z);
      buf.n.push(n.x, n.y, n.z);
      buf.c.push(tint.r, tint.g, tint.b);
    }
  }
  function finish(materials: SceneryMaterials, far = false) {
    const group = new T.Group();
    for (const name of Object.keys(surfaces) as Surface[]) {
      const b = surfaces[name];
      if (!b.p.length) continue;
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(b.p, 3));
      if (b.c.length) g.setAttribute("color", new T.Float32BufferAttribute(b.c, 3));
      if (b.n.length) g.setAttribute("normal", new T.Float32BufferAttribute(b.n, 3));
      if (name === "shade") g.setAttribute("uv", new T.Float32BufferAttribute(b.extra, 2));
      if (name === "panel") g.setAttribute("tri", new T.Float32BufferAttribute(b.extra, 3));
      if (b.indices.length) g.setIndex(b.indices);
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, materials[far && name === "solid" ? "tall" : name]);
      mesh.name = "Joyride " + name;
      group.add(mesh);
    }
    if (points.length) {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(points, 3));
      g.setAttribute("aCol", new T.Float32BufferAttribute(rgb, 3));
      g.setAttribute("size", new T.Float32BufferAttribute(sizes, 1));
      g.computeBoundingSphere();
      group.add(new T.Points(g, materials.beacons));
    }
    return group;
  }
  return {
    site,
    stand,
    local,
    direction,
    box,
    rod,
    post,
    rock,
    contact,
    castStrip,
    pin,
    triangle,
    panel: surfaces.panel,
    ico: parts.panel.attributes.position,
    finish,
  };
}
export type SceneryBatch = ReturnType<typeof sceneryBatch>;

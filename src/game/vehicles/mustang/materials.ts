import * as THREE from "three";
import { capLight } from "@/lib/cap-light";
import type { MustangTrim } from "./spec";
import { WHEEL } from "./body";
import { DETAIL, SLOT, type Finishes } from "./geometry";
import { DAMAGE, DAMAGE_PARS } from "./paintDamage";

type Rgb = readonly [number, number, number];
const BLACK_CLOTH: Rgb = [0.02, 0.02, 0.022];

/** Everything that is not paint: colour, roughness, metalness and grain, by the model's own names. */
export function finishesFor(trim: MustangTrim): Finishes {
  const f = (color: Rgb, roughness: number, metalness = 0, detail: number = DETAIL.plain) => ({ color, roughness, metalness, detail });
  const [r, g, b] = trim.leather;
  const clear = (color: Rgb, cover: number) => f(color, 0.02, 0, cover);
  return {
    // Outside.
    vinyl: f(trim.roof, 0.6, 0, DETAIL.cloth),
    seal: f([0.012, 0.012, 0.013], 0.55),
    rubber: f([0.016, 0.016, 0.017], 0.62),
    void: f([0.006, 0.006, 0.007], 0.9),
    liner: f([0.006, 0.006, 0.007], 0.9, 0, DETAIL.liner),
    chrome: f([0.86, 0.87, 0.88], 0.07, 1),
    badge: f([0.012, 0.035, 0.22], 0.2),
    tail_red: f([0.55, 0.02, 0.02], 0.25),
    plate: f([0.74, 0.735, 0.7], 0.4),
    etch: f([0.56, 0.555, 0.525], 0.55),
    mirror: f([0.9, 0.91, 0.92], 0.015, 1),
    // Wheels.
    alloy: f([0.7, 0.71, 0.73], 0.27, 0.92, DETAIL.brushed),
    tyre: f([0.019, 0.019, 0.02], 0.8, 0, DETAIL.tyre),
    disc: f([0.42, 0.41, 0.4], 0.3, 1),
    steel: f([0.5, 0.49, 0.48], 0.34, 1),
    // Inside.
    seat: f(trim.leather, 0.43, 0, DETAIL.leather),
    trim: f([r * 0.74, g * 0.74, b * 0.74], 0.54, 0, DETAIL.vinyl),
    pad: f([0.02, 0.02, 0.021], 0.55, 0, DETAIL.vinyl),
    black: f([0.018, 0.018, 0.0195], 0.46, 0, DETAIL.vinyl),
    steel_grey: f([0.06, 0.062, 0.066], 0.45),
    boot: f(BLACK_CLOTH, 0.92, 0, DETAIL.cloth),
    carpet: f(BLACK_CLOTH, 0.98, 0, DETAIL.carpet),
    white: f([0.85, 0.85, 0.83], 0.5),
    dial: f([0.02, 0.02, 0.022], 0.5),
    needle: f([0.95, 0.16, 0.03], 0.4),
    // Lamps: what is behind the lens.
    reflector: f([0.82, 0.83, 0.84], 0.16, 1),
    reflector_red: f([0.62, 0.035, 0.028], 0.22, 0.75),
    amber: f([0.95, 0.27, 0.015], 0.25, 0.35),
    amber_bulb: f([0.95, 0.38, 0.05], 0.2),
    bulb: f([0.9, 0.9, 0.88], 0.1),
    // Glass: its tint, and how much it covers.
    glass: clear([0.016, 0.03, 0.026], 0.13),
    lens: clear([0.03, 0.03, 0.03], 0.05),
    flute: clear([0.4, 0.4, 0.4], 0.14),
    lens_rim: clear([0.3, 0.3, 0.29], 0.5),
    lens_red: clear([0.3, 0.006, 0.006], 0.6),
    lens_smoke: clear([0.02, 0.02, 0.02], 0.5),
  };
}

const NOISE = /* glsl */ `
varying vec3 vRest;
varying vec3 vRestNormal;
varying float vWear;
varying float vShade;
float muHash( vec3 p ) {
  p = fract( p * 0.3183099 + 0.1 );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float muNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( muHash( i ), muHash( i + vec3( 1, 0, 0 ) ), f.x ),
         mix( muHash( i + vec3( 0, 1, 0 ) ), muHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( muHash( i + vec3( 0, 0, 1 ) ), muHash( i + vec3( 1, 0, 1 ) ), f.x ),
         mix( muHash( i + vec3( 0, 1, 1 ) ), muHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
    f.z );
}
// Surface gradient of a height field, from screen derivatives.
vec3 muBump( vec3 n, vec3 p, float h ) {
  vec3 dx = dFdx( p );
  vec3 dy = dFdy( p );
  vec3 a = cross( dy, n );
  vec3 b = cross( n, dx );
  float det = dot( dx, a );
  vec3 g = sign( det ) * ( dFdx( h ) * a + dFdy( h ) * b );
  return normalize( abs( det ) * n - g );
}
`;
const VERTEX_PARS = /* glsl */ `
attribute vec3 rest;
attribute float wear;
attribute float shade;
varying vec3 vRest;
varying vec3 vRestNormal;
varying float vWear;
varying float vShade;
`;
const VERTEX = /* glsl */ `
vRest = rest;
vRestNormal = normal;
vWear = wear;
vShade = shade;
`;

/**
 * Light from all round reaches a corner only as far as the corner can see out, and then
 * bounces about in there taking the surface's colour with it (Jimenez et al. 2016, a fit):
 * without that a red cabin is merely a dark one.
 */
const OCCLUSION = /* glsl */ `#include <aomap_fragment>
{
  float muSeen = saturate( dot( geometryNormal, geometryViewDir ) );
  vec3 muHue = min( material.diffuseColor * 1.6, vec3( 1.0 ) );
  vec3 muBounced = ( ( vShade * ( 2.0404 * muHue - 0.3324 ) + ( 0.6417 - 4.7951 * muHue ) ) * vShade + ( 2.7552 * muHue + 0.6903 ) ) * vShade;
  reflectedLight.indirectDiffuse *= max( vec3( vShade ), muBounced );
  reflectedLight.indirectSpecular *= computeSpecularOcclusion( muSeen, vShade, material.roughness );
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect *= computeSpecularOcclusion( saturate( dot( geometryClearcoatNormal, geometryViewDir ) ), vShade, material.clearcoatRoughness );
  #endif
}`;

/** Red dust the car has picked up: heavier low down, a film on what faces up. */
const DUST = /* glsl */ `
// Streaks follow the body, including when the soft skin deforms.
float muSpray = muNoise( vRest * vec3( 9., 24., 5. ) );
float muDust = ( 1. - smoothstep( .21, .83, vRest.y + ( muNoise( vRest * 5.0 ) - 0.5 ) * .39 ) )
  * ( .32 + .5 * muSpray );
muDust += smoothstep( 0.6, 1.0, vRestNormal.y ) * 0.05;
muDust = clamp( muDust * ( 0.5 + muNoise( vRest * 23.0 ) * 0.8 ), 0.0, 1.0 ) * uDust;
`;

/** A turn about two axes, as GLSL. */
function turned(a: number, b: number): string {
  const e = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(a, b, 0)).elements;
  return `mat3( ${[0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => e[i].toFixed(4)).join(", ")} )`;
}

/**
 * One size of spatter. Each cell of a lattice holds at most one drop, placed so it
 * never touches the cell's walls: round, whole, and one lookup to find. `px` is the
 * width of a pixel in cells. Drops smaller than that become the tint they add up to.
 */
const DROPS = /* glsl */ `
vec3 muHash3( vec3 p ) {
  p = fract( p * vec3( .1031, .1030, .0973 ) );
  p += dot( p, p.yxz + 33.33 );
  return fract( ( p.xxy + p.yxx ) * p.zyx );
}
float muDrops( vec3 p, float amount, float px ) {
  vec3 cell = floor( p );
  vec3 h = muHash3( cell ), k = muHash3( cell + 71.7 );
  // Fewer drops means smaller ones too, so none is ever cut in half.
  float r = mix( .14, .355, h.x * h.x ) * smoothstep( h.y, h.y + .3, amount * 1.3 );
  vec3 q = p - cell - .5 - ( k - .5 ) * ( 1. - 2.8 * r );
  // Not quite round: it hit at an angle and ran a little.
  float d = length( q ) * ( 1. + .13 * sin( q.y * 9. / ( r + .05 ) + k.x * 6.3 ) * k.y );
  float soft = max( px * .8, r * .2 );
  float drop = ( 1. - smoothstep( r - soft, r + soft, d ) ) * step( .01, r ) * ( .55 + .45 * h.z );
  return mix( drop, amount * .075, smoothstep( .2, .5, px ) );
}`;

/**
 * What a wet road throws at a car driven hard: a film along the sills, fans of
 * grit behind each wheel, drops that thin out with height, and the runs the
 * rain cuts through all of it. Fine enough to stay sharp from a step away.
 */
const SPRAY = /* glsl */ `
float muUp = 1. - smoothstep( .16, .74, vRest.y );
// Metres behind the nearer wheel ahead of this point, and the plume it leaves there.
float muBack = vRest.z < ${WHEEL.rearX.toFixed(3)} + .2 ? ${WHEEL.rearX.toFixed(3)} - vRest.z : ${WHEEL.frontX.toFixed(3)} - vRest.z;
float muFan = smoothstep( .1, .42, muBack ) * exp( -max( 0., muBack - .4 ) * 1.5 ) * ( 1. - smoothstep( .3, .95, vRest.y - muBack * .16 ) );
float muRun = muNoise( vec3( vRest.x * 46., vRest.y * 2.4, vRest.z * 46. ) );
float muPatch = muNoise( vRest * vec3( 17., 15., 9. ) + 4. );
float muThrown = clamp( .55 * muUp * muUp + .75 * muFan, 0., 1. );
float muDust = muThrown * ( .13 + .30 * muRun * muRun + .20 * muPatch );
// Drops fly back and up from the tyre, and stretch that way. Each size has its own turn, which hides the lattice.
vec3 muFly = vec3( vRest.x, vRest.y + vRest.z * .22, vRest.z * .68 );
float muPx = length( fwidth( vRest ) );
// The bonnet, the roof and the glass line stay clean, and most of the paint costs nothing extra.
if ( muThrown > .004 ) {
  float muMany = muThrown * ( .35 + 1.1 * muPatch );
  float muWet = muDrops( ${turned(0.5, 1.1)} * muFly * 52., muMany * .8, muPx * 52. );
  muWet = max( muWet, muDrops( ${turned(1.3, 0.4)} * muFly * 98. + 5., muMany, muPx * 98. ) );
  muWet = max( muWet, .8 * muDrops( ${turned(2.2, 0.8)} * muFly * 196. + 9., muMany * 1.2, muPx * 196. ) );
  muDust += .74 * muWet;
}
muDust = clamp( muDust, 0., .86 ) * uDust;
`;

type Patch = (shader: THREE.WebGLProgramParametersWithUniforms) => void;
function patched<T extends THREE.Material>(material: T, key: string, patch: Patch): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_PARS}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERTEX}`);
    patch(shader);
    shader.fragmentShader = shader.fragmentShader.replace("#include <aomap_fragment>", OCCLUSION);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/**
 * White two-stage enamel. The base coat scatters, the clear coat reflects, and both
 * give way where the body has been folded or scraped (paintDamage.ts).
 */
export function paintMaterial(trim: MustangTrim, rigid = false): THREE.MeshPhysicalMaterial {
  const [r, g, b] = trim.paint;
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace),
    roughness: 0.52,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.045,
  });
  const dust = { value: 0.8 };
  if (rigid) m.defines = { ...m.defines, RIGID_FINISH: 1 };
  return patched(m, "mustang-paint", (shader) => {
    shader.uniforms.uDust = dust;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 surface;\nattribute vec4 rub;\nvarying vec3 vRub;\nvarying float vPlastic;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRub = rub.xyz;\nvPlastic = surface.x;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uDust;\n${NOISE}\n${DROPS}\n${DAMAGE_PARS}`)
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
#ifdef RIGID_FINISH
  // poseRigid never dents the mesh. Specialize the exact zero-wear case
  // while keeping dust, grain, clearcoat and environmental reflections.
  const float muBare = 0., muPrimer = 0., muDull = 0.;
  const vec3 muCrease = vec3(0.);
#else
  ${DAMAGE}
#endif
#ifdef RIGID_FINISH
  ${SPRAY}
  // Wet earth is darker than dry.
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.19, 0.098, 0.058 ), muDust );
#else
  ${DUST}
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.15, 0.065 ), muDust );
#endif`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix( mix( mix( roughnessFactor, 0.85, muPrimer ), mix( 0.4, 0.75, vPlastic ), muBare ), 0.95, muDust );",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "#include <metalnessmap_fragment>\nmetalnessFactor = muBare * ( 1.0 - vPlastic ) * 0.9;",
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nnormal = normalize( normal + muCrease * faceDirection );",
      )
      .replace(
        "#include <clearcoat_normal_fragment_begin>",
        `#include <clearcoat_normal_fragment_begin>
#ifdef USE_CLEARCOAT
  // Orange peel: sprayed enamel is never quite flat.
  float muPeel = ( muNoise( vRest * 260.0 ) + muNoise( vRest * 610.0 ) * 0.5 ) * 0.000032;
  clearcoatNormal = muBump( normalize( clearcoatNormal + muCrease * faceDirection ), - vViewPosition, muPeel * ( 1. - smoothstep( 2.0, 9.0, vViewPosition.z ) ) );
#endif`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        "#include <lights_physical_fragment>\nmaterial.clearcoatRoughness = mix( material.clearcoatRoughness, 0.5, muDull );\nmaterial.clearcoat *= ( 1.0 - max( muBare, muPrimer ) ) * ( 1.0 - 0.9 * smoothstep( 0.05, 0.6, muDust ) );",
      );
  });
}

/** Leather, vinyl, carpet, rubber and bright metal in one material, told apart per vertex. */
export function solidMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    vertexColors: true,
    // Linings and trims are single sheets, seen from behind through a window or an open door.
    side: THREE.DoubleSide,
    shadowSide: THREE.BackSide,
  });
  const dust = { value: 0.55 };
  return patched(m, "mustang-solid", (shader) => {
    shader.uniforms.uDust = dust;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 surface;\nvarying vec3 vSurface;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = surface;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
if ( surface.z == ${DETAIL.liner}.0 ) {
  // A sheet behind crumpled panels must not show in front of them. Moved straight away
  // from the eye it covers the same pixels, but loses to any panel this close behind it.
  mvPosition.xyz *= 1.0 + 0.18 * smoothstep( 0.05, 0.4, wear ) / max( length( mvPosition.xyz ), 0.1 );
  gl_Position = projectionMatrix * mvPosition;
}`,
      )
      .replace(
        "vShade = shade;",
        `// The bake knows only how much sky a corner sees. A cabin is also lit by its own sunlit parts.
vShade = surface.z == ${DETAIL.leather}.0 || surface.z == ${DETAIL.vinyl}.0 ? mix( 0.38, 1.0, shade ) : shade;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vSurface;\nuniform float uDust;\n${NOISE}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
float muKind = floor( vSurface.z + 0.5 );
float muNear = smoothstep( 6.0, 1.2, vViewPosition.z );
float muGrain = 0.0;
if ( muKind == ${DETAIL.leather}.0 ) {
  // Pebbled hide, and creases where people sit.
  vec3 q = vRest * 420.0;
  muGrain = ( abs( muNoise( q ) - 0.5 ) + abs( muNoise( q * 0.47 + 7.0 ) - 0.5 ) ) * 0.00022;
  float crease = 1.0 - abs( muNoise( vRest * vec3( 14.0, 30.0, 14.0 ) ) - 0.5 ) * 2.0;
  muGrain -= smoothstep( 0.93, 1.0, crease ) * 0.0006;
  diffuseColor.rgb *= 0.9 + 0.16 * muNoise( vRest * 7.0 );
} else if ( muKind == ${DETAIL.carpet}.0 ) {
  float pile = muNoise( vRest * 640.0 );
  muGrain = pile * 0.0012;
  diffuseColor.rgb *= mix( 1.0, 0.45 + pile * 1.1, muNear );
} else if ( muKind == ${DETAIL.vinyl}.0 ) {
  muGrain = muNoise( vRest * 700.0 ) * 0.00012;
} else if ( muKind == ${DETAIL.cloth}.0 ) {
  // Coated cloth: a fine, slightly uneven weave.
  vec3 q = vRest * 520.0;
  muGrain = ( sin( q.x + q.z * 0.35 ) * sin( q.z - q.x * 0.35 + q.y ) + muNoise( vRest * 260.0 ) ) * 0.00009;
  diffuseColor.rgb *= 0.95 + 0.08 * muNoise( vRest * 9.0 );
} else if ( muKind == ${DETAIL.tyre}.0 ) {
  diffuseColor.rgb *= 0.8 + 0.5 * muNoise( vRest * 60.0 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.2, 0.085, 0.04 ), 0.05 + 0.16 * muNoise( vRest * 17.0 ) );
} else if ( muKind == ${DETAIL.brushed}.0 ) {
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.2, 0.085, 0.04 ), 0.1 * muNoise( vRest * 21.0 ) );
}
diffuseColor.rgb *= 1.0 - 0.5 * smoothstep( 0.35, 0.9, vWear );`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurface.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y;")
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nif ( muGrain != 0.0 && muNear > 0.0 ) normal = muBump( normal, - vViewPosition, muGrain * muNear );",
      );
  });
}

/** Lamp lenses. The four circuits share one draw; a uniform says which are lit. */
export function lampMaterial(circuits: { value: THREE.Vector4 }): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    vertexColors: true,
    emissive: "#ffffff",
    clearcoat: 1,
    clearcoatRoughness: 0.03,
  });
  return patched(m, "mustang-lamp", (shader) => {
    shader.uniforms.uCircuits = circuits;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 surface;\nvarying vec3 vSurface;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = surface;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vSurface;\nuniform vec4 uCircuits;\n${NOISE}`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurface.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
float muKind = floor( vSurface.z + 0.5 );
float muLit = muKind < 0.5 ? uCircuits.x : muKind < 1.5 ? uCircuits.y : muKind < 2.5 ? uCircuits.z : muKind < 3.5 ? uCircuits.w : max( uCircuits.y - 1.6, 0.0 );
muLit *= 1.0 - smoothstep( 0.3, 0.5, vWear );
totalEmissiveRadiance = vColor.rgb * muLit;`,
      );
  });
}

/** Every clear part, tinted per vertex: a full-strength reflection, crazed once it is hit. */
export function glassMaterial(rigid = false): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.02,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    specularIntensity: 1,
    premultipliedAlpha: true,
  });
  if (rigid) m.defines = { ...m.defines, RIGID_FINISH: 1 };
  return patched(m, "mustang-glass", (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 surface;\nvarying float vCover;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCover = surface.z;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying float vCover;\n${NOISE}`)
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a = vCover;")
      .replace(
        "#include <opaque_fragment>",
        `float muEdge = pow( 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) ), 4.0 );
#ifdef RIGID_FINISH
diffuseColor.a = mix( diffuseColor.a, 0.9, muEdge );
#else
// Laminated glass cracks into a web and stays put.
vec2 muP = vRest.xy * 26.0;
vec2 muCell = floor( muP );
float muA = 9.0;
float muB = 9.0;
for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) {
  vec2 c = muCell + vec2( i, j );
  vec2 o = vec2( muHash( vec3( c, 1.0 ) ), muHash( vec3( c, 5.0 ) ) );
  float d = length( c + o - muP );
  if ( d < muA ) { muB = muA; muA = d; } else if ( d < muB ) muB = d;
}
float muCrack = ( 1.0 - smoothstep( 0.0, 0.035 + fwidth( muB - muA ), muB - muA ) ) * smoothstep( 0.1, 0.24, vWear );
outgoingLight = mix( outgoingLight, outgoingLight + vec3( 0.35 ) * ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + 0.35 ), muCrack );
diffuseColor.a = max( mix( diffuseColor.a, 0.9, muEdge ), max( muCrack * 0.75, smoothstep( 0.1, 0.4, vWear ) * 0.22 ) );
#endif
#include <opaque_fragment>
// Glass reflects at full strength however clear it is: only the light from the
// glass itself is weighted by its opacity, and the blend adds the reflection on top.
vec3 muSpec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
gl_FragColor = vec4( max( outgoingLight - muSpec, 0.0 ) * diffuseColor.a + muSpec, diffuseColor.a );
${capLight("gl_FragColor.rgb")}`,
      )
      .replace("#include <premultiplied_alpha_fragment>", "");
  });
}

const UNSEEN = new THREE.MeshBasicMaterial({ visible: false });

/**
 * One moving part of the car, `materials` in slot order. The glass is drawn by a second
 * mesh over the same corners, because it must not cast the shadow of a steel plate:
 * the sun has to get into the cabin.
 */
export function partMesh(geometry: THREE.BufferGeometry, materials: THREE.Material[]): THREE.Mesh {
  const only = (glass: boolean) => materials.map((m, slot) => ((slot === SLOT.glass) === glass ? m : UNSEEN));
  const mesh = new THREE.Mesh(geometry, only(false));
  mesh.castShadow = mesh.receiveShadow = true;
  if (geometry.groups.some((g) => g.materialIndex === SLOT.glass)) {
    const panes = new THREE.Mesh(geometry, only(true));
    panes.receiveShadow = true;
    mesh.add(panes);
  }
  return mesh;
}

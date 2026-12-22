import * as THREE from "three";
import type { MustangTrim } from "./spec";
import { DETAIL, type Finishes } from "./geometry";

const SCARLET_TRIM = [0.31, 0.013, 0.018] as const;
const SCARLET_CARPET = [0.25, 0.009, 0.013] as const;

/** Everything that is not paint or glass: colour, roughness, metalness and grain. */
export function finishesFor(trim: MustangTrim, boot: readonly [number, number, number]): Finishes {
  return {
    trim: { color: SCARLET_TRIM, roughness: 0.56, metalness: 0, detail: DETAIL.vinyl },
    seat: { color: trim.leather, roughness: 0.44, metalness: 0, detail: DETAIL.leather },
    carpet: { color: SCARLET_CARPET, roughness: 0.98, metalness: 0, detail: DETAIL.carpet },
    boot: { color: boot, roughness: 0.62, metalness: 0, detail: DETAIL.vinyl },
    chrome: { color: [0.86, 0.87, 0.88], roughness: 0.07, metalness: 1, detail: DETAIL.plain },
    alloy: { color: [0.72, 0.73, 0.74], roughness: 0.24, metalness: 1, detail: DETAIL.brushed },
    rubber: { color: [0.016, 0.016, 0.017], roughness: 0.86, metalness: 0, detail: DETAIL.tyre },
    dark: { color: [0.014, 0.014, 0.015], roughness: 0.55, metalness: 0, detail: DETAIL.vinyl },
    dial: { color: [0.82, 0.82, 0.78], roughness: 0.5, metalness: 0, detail: DETAIL.plain },
    lamp: { color: [0.78, 0.81, 0.84], roughness: 0.12, metalness: 0.55, detail: 0 },
    amber: { color: [0.72, 0.2, 0.012], roughness: 0.14, metalness: 0.1, detail: 0 },
    lens: { color: [0.36, 0.008, 0.01], roughness: 0.12, metalness: 0.1, detail: 0 },
  };
}

const NOISE = /* glsl */ `
varying vec3 vRest;
varying vec3 vRestNormal;
varying float vWear;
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
attribute float wear;
varying vec3 vRest;
varying vec3 vRestNormal;
varying float vWear;
`;
const VERTEX = /* glsl */ `
vRest = position;
vRestNormal = normal;
vWear = wear;
`;

/** Red dust the car has picked up: heavier low down, a film on what faces up. */
const DUST = /* glsl */ `
float muDust = smoothstep( 0.62, 0.16, vRest.y + ( muNoise( vRest * 5.0 ) - 0.5 ) * 0.3 ) * 0.5;
muDust += smoothstep( 0.6, 1.0, vRestNormal.y ) * 0.05;
muDust = clamp( muDust * ( 0.5 + muNoise( vRest * 23.0 ) * 0.8 ), 0.0, 1.0 ) * uDust;
`;

type Patch = (shader: THREE.WebGLProgramParametersWithUniforms) => void;
function patched<T extends THREE.Material>(material: T, key: string, patch: Patch): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_PARS}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERTEX}`);
    patch(shader);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/**
 * White two-stage enamel. The base coat scatters, the clear coat reflects, and both
 * give way to primer and torn steel where the body has been folded. Shut lines that
 * are not real gaps (bonnet, boot lid, bumper covers) are drawn from the uv, which
 * says which face of the car a point is on.
 */
export function paintMaterial(trim: MustangTrim): THREE.MeshPhysicalMaterial {
  const [r, g, b] = trim.paint;
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace),
    roughness: 0.52,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.045,
  });
  const dust = { value: 0.8 };
  return patched(m, "mustang-paint", (shader) => {
    shader.uniforms.uDust = dust;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPanel;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPanel = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec2 vPanel;
uniform float uDust;
${NOISE}
float muLine( float d, float half_ ) {
  float w = fwidth( d ) + 1e-5;
  return ( 1.0 - smoothstep( half_, half_ + w * 1.4, abs( d ) ) ) * clamp( half_ * 2.0 / w, 0.0, 1.0 );
}
float muSpan( float x, float a, float b ) { return step( a, x ) * step( x, b ); }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
float muSeam = 0.0;
// The seam above each bumper cover runs right round the corners, so it is measured
// along the metal, whichever way that faces.
float muSlope = sqrt( max( 0.02, 1.0 - vRestNormal.y * vRestNormal.y ) );
if ( vRest.z > 2.0 ) muSeam = muLine( ( vRest.y - 0.568 ) / muSlope, 0.0021 );
if ( vRest.z < -2.06 ) muSeam = muLine( ( vRest.y - 0.615 ) / muSlope, 0.0021 );
if ( vPanel.x > 15.0 ) {
} else if ( vPanel.x > 5.0 ) {
  float x = vPanel.x - 10.0;
  float y = vPanel.y;
  // Flanks: bumper covers, and the fuel door on the right.
  muSeam = max( muSeam, max( muLine( x - 2.0, 0.002 ) * step( y, 0.568 ), muLine( x + 2.06, 0.002 ) * step( y, 0.615 ) ) );
  if ( vRest.x < 0.0 ) {
    vec2 q = abs( vec2( x + 1.62, y - 0.79 ) ) - vec2( 0.062, 0.05 );
    muSeam = max( muSeam, muLine( length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - 0.012, 0.0018 ) );
  }
} else {
  float x = vPanel.x;
  float z = abs( vPanel.y );
  // Bonnet and boot lid.
  muSeam = max( muSeam, muLine( z - 0.655, 0.0026 ) * muSpan( x, 0.8, 2.08 ) );
  muSeam = max( muSeam, muLine( x - 0.8, 0.003 ) * step( z, 0.655 ) );
  muSeam = max( muSeam, max( muLine( z - 0.6, 0.0024 ) * step( x, -1.45 ), muLine( x + 1.45, 0.0026 ) * step( z, 0.6 ) ) );
}
// Enamel holds on until the metal under it has really flowed, then flakes along the folds.
float muHurt = smoothstep( 0.12, 1.1, vWear );
float muFlake = muNoise( vRest * 31.0 ) * 0.55 + muNoise( vRest * vec3( 110.0, 12.0, 90.0 ) ) * 0.3 + muNoise( vRest * 140.0 ) * 0.15;
float muTorn = smoothstep( 0.0, 0.05, muHurt * 0.4 - muFlake ) * step( 0.001, muHurt );
float muPrimer = smoothstep( 0.0, 0.05, muHurt * 0.4 - muFlake + 0.05 ) * step( 0.001, muHurt ) * ( 1.0 - muTorn );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.2, 0.19, 0.18 ), muPrimer );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.32, 0.31, 0.3 ), muTorn );
${DUST}
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.15, 0.065 ), muDust );
diffuseColor.rgb *= 1.0 - muSeam * 0.93;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix( mix( roughnessFactor, 0.42, muTorn ), 0.95, muDust );",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "#include <metalnessmap_fragment>\nmetalnessFactor = muTorn * 0.85;",
      )
      .replace(
        "#include <clearcoat_normal_fragment_begin>",
        `#include <clearcoat_normal_fragment_begin>
#ifdef USE_CLEARCOAT
  // Orange peel: sprayed enamel is never quite flat.
  float muPeel = ( muNoise( vRest * 260.0 ) + muNoise( vRest * 610.0 ) * 0.5 ) * 0.000032;
  clearcoatNormal = muBump( clearcoatNormal, - vViewPosition, muPeel * smoothstep( 9.0, 2.0, vViewPosition.z ) );
#endif`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        "#include <lights_physical_fragment>\nmaterial.clearcoat *= ( 1.0 - max( muTorn, muPrimer ) ) * ( 1.0 - 0.9 * smoothstep( 0.05, 0.6, muDust ) ) * ( 1.0 - muSeam );",
      );
  });
}

/** Leather, vinyl, carpet, rubber and bright metal in one material, told apart per vertex. */
export function solidMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true });
  const dust = { value: 0.55 };
  return patched(m, "mustang-solid", (shader) => {
    shader.uniforms.uDust = dust;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 surface;\nvarying vec3 vSurface;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurface = surface;");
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
float muLit = muKind < 0.5 ? uCircuits.x : muKind < 1.5 ? uCircuits.y : muKind < 2.5 ? uCircuits.z : uCircuits.w;
muLit *= 1.0 - smoothstep( 0.3, 0.5, vWear );
// Fluted glass spreads the filament into vertical bars.
totalEmissiveRadiance = vColor.rgb * muLit * ( 0.75 + 0.5 * abs( sin( vRest.x * 330.0 ) ) );`,
      );
  });
}

/** Windshield glass: a green tint, a full-strength reflection, crazed once it is hit. */
export function glassMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: "#0f1a17",
    roughness: 0.02,
    metalness: 0,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    side: THREE.DoubleSide,
    specularIntensity: 1,
    premultipliedAlpha: true,
  });
  return patched(m, "mustang-glass", (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${NOISE}`)
      .replace(
        "#include <opaque_fragment>",
        `float muEdge = pow( 1.0 - saturate( abs( dot( geometryNormal, geometryViewDir ) ) ), 4.0 );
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
#include <opaque_fragment>
// Glass reflects at full strength however clear it is: only the light from the
// glass itself is weighted by its opacity, and the blend adds the reflection on top.
vec3 muSpec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
gl_FragColor = vec4( max( outgoingLight - muSpec, 0.0 ) * diffuseColor.a + muSpec, diffuseColor.a );`,
      )
      .replace("#include <premultiplied_alpha_fragment>", "");
  });
}

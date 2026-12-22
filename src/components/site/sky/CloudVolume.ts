import * as THREE from "three";
import { AERIAL_GLSL, CLOUD_NOISE_GLSL, atmosphereUniforms } from "./shaderChunks";

/**
 * Cumulus with real depth. A tiling volume of billowy noise is grown on the GPU once;
 * the clouds it carves out of the site's coverage field (the one that already casts
 * their shadows on the plain) are then marched through, and lit through, into a
 * panorama of the upper sky. One tile of the panorama is worked out per frame and
 * blended into what is there, so the whole sky costs a frame no more than a small
 * window of it would. The sky dome lays the panorama over its atmosphere.
 */
const NOISE = 96;
const WIDTH = 3072;
const HEIGHT = 768;
const TILES_X = 12;
const TILES_Y = 4;
const TILES = TILES_X * TILES_Y;
/** The coverage field around the camera, for the march to look up (m across, texels). */
const MAP_SPAN = 90_000;
const MAP_SIZE = 1536;
/** Depth of the layer the clouds may fill, above the base in pgCloud.z (m). */
const DEPTH = 1150;

/** Panorama coordinates: azimuth across; elevation up, with most rows near the horizon. */
export const CLOUD_PANORAMA_GLSL = /* glsl */ `
vec2 pgPanoUv( vec3 d ) {
  float az = atan( d.x, d.z ) / 6.283185307 + 0.5;
  return vec2( az, pow( asin( clamp( d.y, 0.0, 1.0 ) ) / 1.570796327, 0.6 ) );
}
`;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

const NOISE_FRAGMENT = /* glsl */ `
uniform float uSlice;
varying vec2 vUv;
vec3 hash3( vec3 p, float period ) {
  p = mod( p, period );
  p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) + 0.071 );
  p += dot( p, p.yxz + 33.33 );
  return fract( ( p.xxy + p.yxx ) * p.zyx );
}
float gradient( vec3 x, float period ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  vec3 u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
  float n[ 8 ];
  for ( int k = 0; k < 8; k ++ ) {
    vec3 o = vec3( k & 1, ( k >> 1 ) & 1, ( k >> 2 ) & 1 );
    n[ k ] = dot( hash3( i + o, period ) * 2.0 - 1.0, f - o );
  }
  return mix( mix( mix( n[ 0 ], n[ 1 ], u.x ), mix( n[ 2 ], n[ 3 ], u.x ), u.y ),
    mix( mix( n[ 4 ], n[ 5 ], u.x ), mix( n[ 6 ], n[ 7 ], u.x ), u.y ), u.z );
}
// Packed bubbles: 1 at a cell's centre, 0 between cells.
float bubbles( vec3 x, float period ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  float near = 1.0;
  for ( int a = -1; a <= 1; a ++ ) for ( int b = -1; b <= 1; b ++ ) for ( int c = -1; c <= 1; c ++ ) {
    vec3 o = vec3( a, b, c );
    vec3 r = o + hash3( i + o, period ) - f;
    near = min( near, dot( r, r ) );
  }
  return 1.0 - sqrt( near );
}
void main() {
  vec3 p = vec3( vUv, uSlice );
  float g = gradient( p * 4.0, 4.0 ) + 0.5 * gradient( p * 8.0, 8.0 ) + 0.25 * gradient( p * 16.0, 16.0 );
  float w = 0.6 * bubbles( p * 4.0, 4.0 ) + 0.28 * bubbles( p * 9.0, 9.0 ) + 0.12 * bubbles( p * 18.0, 18.0 );
  float shape = clamp( ( g * 0.62 + 0.5 ) * 0.45 + w * 0.8, 0.0, 1.0 );
  float detail = 0.6 * bubbles( p * 6.0, 6.0 ) + 0.27 * bubbles( p * 12.0, 12.0 ) + 0.13 * bubbles( p * 24.0, 24.0 );
  gl_FragColor = vec4( shape, detail, 0.0, 1.0 );
}
`;

const MAP_FRAGMENT = /* glsl */ `
uniform vec4 pgCloud;
uniform vec4 pgCloudWind;
uniform vec4 uMap;
varying vec2 vUv;
${CLOUD_NOISE_GLSL}
void main() {
  float c = pgCloudCoverage( uMap.xy + ( vUv - 0.5 ) * uMap.z, 2.2 );
  gl_FragColor = vec4( c, 0.0, 0.0, 1.0 );
}
`;

const MARCH_FRAGMENT = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform sampler2D uCoverage;
uniform vec4 uMap;
uniform vec3 uEye;
uniform vec4 uTile;
uniform float uJitter;
uniform vec3 pgSunDir;
uniform vec3 pgSunColor;
uniform vec3 pgHazeToward;
uniform vec3 pgHazeSide;
uniform vec3 pgHazeAway;
uniform vec4 pgFog;
uniform vec3 pgFogExt;
uniform vec4 pgFogMisc;
uniform vec4 pgCloud;
uniform vec4 pgCloudWind;
uniform vec3 uCloudSun;
uniform vec3 uCloudAmbTop;
uniform vec3 uCloudAmbBottom;
uniform vec4 uCloudLayer;
varying vec2 vUv;
#define cameraPosition uEye
${AERIAL_GLSL}

const float DEPTH = ${DEPTH.toFixed(1)};

float phase( float mu, float g ) {
  float g2 = g * g;
  return ( 1.0 - g2 ) / ( 12.566371 * pow( max( 1.0 + g2 - 2.0 * g * mu, 1e-4 ), 1.5 ) );
}

// Extinction (1/m) at a point of the layer; "fine" adds the small billows.
float density( vec3 p, bool fine ) {
  float h = ( p.y - pgCloud.z ) / DEPTH;
  if ( h <= 0.0 || h >= 1.0 ) return 0.0;
  float c = texture2D( uCoverage, ( p.xz - uMap.xy ) / uMap.z + 0.5 ).r;
  if ( c <= 0.05 ) return 0.0;
  // Flat bases where the air reaches its dew point, taller where more of it rises.
  float top = mix( 0.14, 1.0, c * sqrt( c ) );
  float profile = smoothstep( 0.0, 0.05, h ) * ( 1.0 - smoothstep( top * 0.35, top, h ) );
  vec3 q = vec3( p.x + pgCloudWind.x, p.y, p.z + pgCloudWind.y );
  float s = 0.62 * texture( uNoise, q / vec3( 2700.0, 2100.0, 2700.0 ) ).r + 0.38 * texture( uNoise, q / 1130.0 ).r;
  // Stretch the noise to the whole of its range: it bunches round the middle.
  s = clamp( ( s - 0.3 ) * 1.5, 0.0, 1.0 );
  float edge = 1.0 - smoothstep( 0.05, 0.55, c ) * profile;
  float d = ( s - edge * 0.92 ) / ( 1.0 - edge * 0.92 );
  if ( d <= 0.0 ) return 0.0;
  if ( fine ) {
    float n = 0.62 * texture( uNoise, q / 820.0 + s * 0.09 ).g + 0.38 * texture( uNoise, q / 235.0 ).g;
    n = mix( 1.0 - n, n, smoothstep( 0.05, 0.3, h ) );
    float bite = 0.5 * n * ( 1.0 - 0.7 * smoothstep( 0.1, 1.0, d ) );
    d = ( d - bite ) / ( 1.0 - bite );
  }
  return clamp( d * 2.0, 0.0, 1.0 ) * 0.046 * uCloudLayer.x;
}

void main() {
  vec2 uv = uTile.xy + vUv * uTile.zw;
  float elev = pow( uv.y, 1.0 / 0.6 ) * 1.570796327;
  float az = ( uv.x - 0.5 ) * 6.283185307;
  vec3 d = vec3( sin( az ) * cos( elev ), sin( elev ), cos( az ) * cos( elev ) );
  vec4 none = vec4( 0.0, 0.0, 0.0, 0.0 );
  gl_FragColor = none;
  if ( d.y < 0.004 || uEye.y > pgCloud.z - 20.0 ) return;
  // The plain curves away: far clouds stand lower, and the last ones behind the hills.
  float bend = d.y + 0.004;
  float t0 = ( pgCloud.z - uEye.y ) / bend;
  float t1 = ( pgCloud.z + DEPTH - uEye.y ) / bend;
  if ( t0 > 42000.0 ) return;
  t1 = min( t1, t0 + 9000.0 );
  float steps = clamp( ( t1 - t0 ) / 42.0, 28.0, 84.0 );
  float ds = ( t1 - t0 ) / steps;
  float jitter = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) + uJitter );
  float mu = dot( d, pgSunDir );
  // The first bounce is strongly forward; every later one is flatter.
  float p1 = 0.75 * phase( mu, 0.78 ) + 0.25 * phase( mu, -0.2 );
  float p2 = 0.7 * phase( mu, 0.42 ) + 0.3 * phase( mu, -0.15 );
  float T = 1.0;
  float reach = 0.0;
  vec3 light = vec3( 0.0 );
  vec3 dir = vec3( d.x, bend, d.z );
  float sunStep = 26.0;
  for ( float i = 0.0; i < steps; i += 1.0 ) {
    float t = t0 + ( i + jitter ) * ds;
    vec3 p = uEye + dir * t;
    float s = density( p, true );
    if ( s <= 0.0 ) continue;
    // Light on its way in: samples spread out as they leave the point.
    float od = 0.0;
    float a = sunStep;
    float along = 0.0;
    for ( int k = 0; k < 6; k ++ ) {
      along += a;
      od += density( p + pgSunDir * ( along - a * 0.5 ), k < 2 ) * a;
      a *= 1.75;
    }
    float h = ( p.y - pgCloud.z ) / DEPTH;
    float sun = 8.0 * p1 * exp( - od ) + 8.0 * p2 * exp( - od * 0.3 ) + 0.95 * exp( - od * 0.06 );
    // Fresh edges have had less light scattered into them than the depths.
    sun *= 1.0 - 0.42 * exp( - s * 130.0 ) * ( 1.0 - 0.7 * smoothstep( 0.3, 0.95, mu ) );
    vec3 amb = mix( uCloudAmbBottom * 0.8, uCloudAmbTop * 1.25, smoothstep( 0.0, 0.5, h ) );
    vec3 S = uCloudSun * sun + amb;
    float through = exp( - s * ds );
    float w = T * ( 1.0 - through );
    light += S * w;
    reach += t * w;
    T *= through;
    if ( T < 0.012 ) { T = 0.0; break; }
  }
  float alpha = 1.0 - T;
  if ( alpha <= 0.0 ) return;
  float aerial = exp( - reach / alpha / 30000.0 );
  vec3 col = mix( pgHazeColor( d ) * alpha, light, aerial );
  float fade = smoothstep( 0.004, 0.03, d.y ) * ( 1.0 - smoothstep( 30000.0, 42000.0, t0 ) );
  gl_FragColor = vec4( col, alpha ) * fade;
}
`;

export class CloudPanorama {
  readonly target: THREE.WebGLRenderTarget;
  /** 0 until the first full sky has been drawn, then eases to 1. */
  ready = 0;
  private readonly noise: THREE.WebGL3DRenderTarget;
  private readonly map: THREE.WebGLRenderTarget;
  private readonly march: THREE.ShaderMaterial;
  private readonly mapper: THREE.ShaderMaterial;
  private readonly grower: THREE.ShaderMaterial;
  private readonly scene = new THREE.Scene();
  private readonly mesh: THREE.Mesh;
  private readonly camera = new THREE.Camera();
  private readonly eye = new THREE.Vector3(Infinity, 0, 0);
  private tile = 0;
  private filled = 0;
  private slice = 0;

  /** `sky` lends its cloud colours, so both always agree on the light. */
  constructor(triangle: THREE.BufferGeometry, sky: Record<string, THREE.IUniform>) {
    this.target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      wrapS: THREE.RepeatWrapping,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.map = new THREE.WebGLRenderTarget(MAP_SIZE, MAP_SIZE, {
      type: THREE.HalfFloatType,
      format: THREE.RedFormat,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.noise = new THREE.WebGL3DRenderTarget(NOISE, NOISE, NOISE, { depthBuffer: false });
    const volume = this.noise.texture;
    volume.format = THREE.RGFormat;
    volume.wrapS = volume.wrapT = volume.wrapR = THREE.RepeatWrapping;
    volume.minFilter = volume.magFilter = THREE.LinearFilter;
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      });
    const uMap = { value: new THREE.Vector4(0, 0, MAP_SPAN, 0) };
    this.grower = pass(NOISE_FRAGMENT, { uSlice: { value: 0 } });
    this.mapper = pass(MAP_FRAGMENT, { ...atmosphereUniforms, uMap });
    this.march = pass(MARCH_FRAGMENT, {
      ...atmosphereUniforms,
      uMap,
      uNoise: { value: volume },
      uCoverage: { value: this.map.texture },
      uEye: { value: new THREE.Vector3() },
      uTile: { value: new THREE.Vector4() },
      uJitter: { value: 0 },
      uCloudSun: sky.uCloudSun,
      uCloudAmbTop: sky.uCloudAmbTop,
      uCloudAmbBottom: sky.uCloudAmbBottom,
      uCloudLayer: sky.uCloudLayer,
    });
    // New light is mixed into what the tile already shows.
    this.march.transparent = true;
    this.march.blending = THREE.CustomBlending;
    this.march.blendSrc = THREE.ConstantAlphaFactor;
    this.march.blendDst = THREE.OneMinusConstantAlphaFactor;
    this.march.blendSrcAlpha = THREE.ConstantAlphaFactor;
    this.march.blendDstAlpha = THREE.OneMinusConstantAlphaFactor;
    this.mesh = new THREE.Mesh(triangle, this.march);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  /** The light changed: start the sky again. */
  invalidate(): void {
    this.filled = 0;
    this.tile = 0;
    this.ready = 0;
  }

  /** One frame's share of the work. */
  update(gl: THREE.WebGLRenderer, eye: THREE.Vector3, dt: number): void {
    const target = gl.getRenderTarget();
    const auto = gl.autoClear;
    const shadows = gl.shadowMap.autoUpdate;
    gl.autoClear = false;
    gl.shadowMap.autoUpdate = false;
    if (this.slice < NOISE) this.grow(gl);
    else this.sweep(gl, eye, dt);
    gl.shadowMap.autoUpdate = shadows;
    gl.autoClear = auto;
    gl.setRenderTarget(target);
  }

  private draw(gl: THREE.WebGLRenderer, material: THREE.ShaderMaterial): void {
    this.mesh.material = material;
    gl.render(this.scene, this.camera);
  }

  private grow(gl: THREE.WebGLRenderer): void {
    for (let k = 0; k < 12 && this.slice < NOISE; k++, this.slice++) {
      this.grower.uniforms.uSlice.value = (this.slice + 0.5) / NOISE;
      gl.setRenderTarget(this.noise, this.slice);
      this.draw(gl, this.grower);
    }
  }

  private sweep(gl: THREE.WebGLRenderer, eye: THREE.Vector3, dt: number): void {
    const jump = this.eye.distanceTo(eye);
    // Carried somewhere else: what was drawn is another place's sky.
    if (jump > 400) this.filled = this.tile = 0;
    if (this.tile === 0) {
      const at = this.march.uniforms.uMap.value as THREE.Vector4;
      const texel = MAP_SPAN / MAP_SIZE;
      at.x = Math.round(eye.x / texel) * texel;
      at.y = Math.round(eye.z / texel) * texel;
      gl.setRenderTarget(this.map);
      this.draw(gl, this.mapper);
      this.march.uniforms.uJitter.value = (this.march.uniforms.uJitter.value + 0.618034) % 1;
    }
    this.eye.copy(eye);
    (this.march.uniforms.uEye.value as THREE.Vector3).copy(eye);
    // The first sky is wanted soon; after that one tile a frame keeps it alive.
    const count = this.filled < TILES ? 4 : 1;
    for (let k = 0; k < count; k++) {
      const x = this.tile % TILES_X;
      const y = Math.floor(this.tile / TILES_X);
      const [w, h] = [WIDTH / TILES_X, HEIGHT / TILES_Y];
      (this.march.uniforms.uTile.value as THREE.Vector4).set(x / TILES_X, y / TILES_Y, 1 / TILES_X, 1 / TILES_Y);
      this.march.blendAlpha = this.filled < TILES ? 1 : 0.34;
      this.target.viewport.set(x * w, y * h, w, h);
      gl.setRenderTarget(this.target);
      this.draw(gl, this.march);
      this.tile = (this.tile + 1) % TILES;
      if (this.filled < TILES) this.filled++;
    }
    if (this.filled >= TILES) this.ready = Math.min(1, this.ready + Math.max(dt, 1 / 60) * 1.5);
  }

  dispose(): void {
    for (const t of [this.target, this.map, this.noise]) t.dispose();
    for (const m of [this.march, this.mapper, this.grower]) m.dispose();
  }
}

/**
 * WGSL for Photon, the path tracer the Mustang studio runs on.
 *
 * One dispatch adds one sample to every pixel: a camera ray, then up to `bounces`
 * scattering events through the car's triangles (a BVH), an analytic ground plane
 * and rectangular area lights, under a baked physical sky with the sun as a disc.
 * Light is gathered two ways at every surface, by sampling the sun and lamps
 * directly and by following the scattered ray, and the two are weighed by multiple
 * importance sampling so neither counts twice. Everything is in physical radiance;
 * exposure and tone mapping happen only when the picture is shown.
 */

/** Must match the Float32Array layout written by `Photon.writeUniforms`. */
export const UNIFORMS = /* wgsl */ `
struct Rect { corner: vec4f, u: vec4f, v: vec4f, radiance: vec4f } // radiance.w 1: unseen by the camera
struct Uniforms {
  camPos: vec4f,      // w: tan(fov/2)
  camFwd: vec4f,      // w: aspect
  camRight: vec4f,    // w: lens radius (m)
  camUp: vec4f,       // w: focus distance (m)
  size: vec4u,        // width, height, sample index, bounces
  sunDir: vec4f,      // w: cos of the sun's angular radius
  sunL: vec4f,        // w: solid angle of the sun
  ground: vec4f,      // rgb albedo, w roughness
  scene: vec4f,       // x ground kind (0 desert, 1 studio floor), y sky scale, z lamps lit, w firefly clamp
  view: vec4f,        // x exposure, y bloom, z hdr headroom (1 = SDR), w denoise strength
  rectCount: vec4u,
  rects: array<Rect, 4>,
  skySize: vec4u,
  seed: vec4u,        // x random seed, y number of domes, z extinction of the air per metre (f32 bits)
  domes: array<vec4f, 4>, // xyz centre, w radius: the site's radomes, far off
}
`;

export const PATH_TRACE = /* wgsl */ `
${UNIFORMS}
@group(0) @binding(0) var<uniform> U: Uniforms;
@group(0) @binding(1) var<storage, read> nodes: array<vec4f>;
@group(0) @binding(2) var<storage, read> geo: array<vec4f>;      // 3 per triangle: v0+material, e1, e2
@group(0) @binding(3) var<storage, read> shade: array<vec4f>;    // 3 per triangle: n0, n1, n2
@group(0) @binding(4) var<storage, read> mats: array<vec4f>;     // 3 per material
@group(0) @binding(5) var<storage, read> sky: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> accum: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> gbuf: array<vec4f>; // 2 per pixel: normal+depth, albedo

const PI = 3.14159265358979;
const INF = 1e30;
const EPS = 1e-4;

// ── random numbers: PCG, one stream per pixel and sample ──────────────────────
var<private> rngState: u32;
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn rand() -> f32 {
  rngState = pcg(rngState);
  return f32(rngState >> 8u) / 16777216.0;
}
fn rand2() -> vec2f { return vec2f(rand(), rand()); }

fn luminance(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }

// ── geometry ─────────────────────────────────────────────────────────────────
struct Hit { t: f32, tri: i32, u: f32, v: f32 }

fn hitTri(i: u32, o: vec3f, d: vec3f, tMax: f32) -> vec3f {
  let a = geo[i * 3u];
  let e1 = geo[i * 3u + 1u].xyz;
  let e2 = geo[i * 3u + 2u].xyz;
  let p = cross(d, e2);
  let det = dot(e1, p);
  if (abs(det) < 1e-12) { return vec3f(INF, 0.0, 0.0); }
  let inv = 1.0 / det;
  let s = o - a.xyz;
  let u = dot(s, p) * inv;
  if (u < 0.0 || u > 1.0) { return vec3f(INF, 0.0, 0.0); }
  let q = cross(s, e1);
  let v = dot(d, q) * inv;
  if (v < 0.0 || u + v > 1.0) { return vec3f(INF, 0.0, 0.0); }
  let t = dot(e2, q) * inv;
  if (t <= EPS || t >= tMax) { return vec3f(INF, 0.0, 0.0); }
  return vec3f(t, u, v);
}

fn hitBox(i: u32, o: vec3f, inv: vec3f, tMax: f32) -> f32 {
  let lo = nodes[i * 2u].xyz;
  let hi = nodes[i * 2u + 1u].xyz;
  let a = (lo - o) * inv;
  let b = (hi - o) * inv;
  let near = max(max(min(a.x, b.x), min(a.y, b.y)), max(min(a.z, b.z), 0.0));
  let far = min(min(max(a.x, b.x), max(a.y, b.y)), min(max(a.z, b.z), tMax));
  return select(INF, near, near <= far);
}

fn intersect(o: vec3f, d: vec3f) -> Hit {
  var best = Hit(INF, -1, 0.0, 0.0);
  let inv = 1.0 / select(d, vec3f(1e-12), abs(d) < vec3f(1e-12));
  var stack: array<u32, 40>;
  var sp = 0u;
  var node = 0u;
  if (hitBox(0u, o, inv, best.t) >= INF) { return best; }
  loop {
    let leafCount = nodes[node * 2u + 1u].w;
    if (leafCount > 0.0) {
      let first = u32(nodes[node * 2u].w);
      let count = u32(leafCount);
      for (var k = first; k < first + count; k++) {
        let h = hitTri(k, o, d, best.t);
        if (h.x < best.t) { best = Hit(h.x, i32(k), h.y, h.z); }
      }
      if (sp == 0u) { break; }
      sp--;
      node = stack[sp];
      continue;
    }
    let l = node + 1u;
    let r = u32(nodes[node * 2u].w);
    let tl = hitBox(l, o, inv, best.t);
    let tr = hitBox(r, o, inv, best.t);
    if (tl < INF && tr < INF) {
      // Nearer child first.
      if (tl <= tr) { node = l; stack[sp] = r; } else { node = r; stack[sp] = l; }
      sp = min(sp + 1u, 39u);
    } else if (tl < INF) { node = l; }
    else if (tr < INF) { node = r; }
    else {
      if (sp == 0u) { break; }
      sp--;
      node = stack[sp];
    }
  }
  return best;
}

/**
 * How much light gets from o to o + d*tMax. Opaque triangles stop it; glass lets
 * most of it through, tinted, which is how the windshield casts a faint shadow.
 */
fn transmittance(o: vec3f, d: vec3f, tMax: f32) -> vec3f {
  var through = vec3f(1.0);
  for (var i = 0u; i < U.seed.y; i++) {
    if (hitDome(i, o, d) < tMax) { return vec3f(0.0); }
  }
  let inv = 1.0 / select(d, vec3f(1e-12), abs(d) < vec3f(1e-12));
  var stack: array<u32, 40>;
  var sp = 0u;
  var node = 0u;
  if (hitBox(0u, o, inv, tMax) >= INF) { return through; }
  loop {
    let leafCount = nodes[node * 2u + 1u].w;
    if (leafCount > 0.0) {
      let first = u32(nodes[node * 2u].w);
      let count = u32(leafCount);
      for (var k = first; k < first + count; k++) {
        let h = hitTri(k, o, d, tMax);
        if (h.x < INF) {
          let m = u32(geo[k * 3u].w);
          if (mats[m * 3u].w == 2.0) { through *= mats[m * 3u].rgb; }
          else { return vec3f(0.0); }
        }
      }
    } else {
      let l = node + 1u;
      let r = u32(nodes[node * 2u].w);
      if (hitBox(r, o, inv, tMax) < INF) { stack[sp] = r; sp = min(sp + 1u, 39u); }
      if (hitBox(l, o, inv, tMax) < INF) { stack[sp] = l; sp = min(sp + 1u, 39u); }
    }
    if (sp == 0u) { break; }
    sp--;
    node = stack[sp];
  }
  return through;
}

// ── sky ──────────────────────────────────────────────────────────────────────
fn skyAt(d: vec3f) -> vec3f {
  let w = U.skySize.x;
  let h = U.skySize.y;
  var phi = atan2(d.z, d.x);
  if (phi < 0.0) { phi += 2.0 * PI; }
  let theta = acos(clamp(d.y, -1.0, 1.0));
  let fx = phi / (2.0 * PI) * f32(w) - 0.5;
  let fy = clamp(theta / PI * f32(h) - 0.5, 0.0, f32(h - 1u));
  let x0 = u32(floor(fx + f32(w))) % w;
  let x1 = (x0 + 1u) % w;
  let y0 = u32(floor(fy));
  let y1 = min(y0 + 1u, h - 1u);
  let tx = fract(fx);
  let ty = fy - floor(fy);
  let a = mix(sky[y0 * w + x0].rgb, sky[y0 * w + x1].rgb, tx);
  let b = mix(sky[y1 * w + x0].rgb, sky[y1 * w + x1].rgb, tx);
  return mix(a, b, ty) * U.scene.y;
}

// ── microfacets ──────────────────────────────────────────────────────────────
fn frame(n: vec3f) -> mat3x3f {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z);
  let b = n.x * n.y * a;
  return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n);
}
fn ggxD(nh: f32, a: f32) -> f32 {
  let a2 = a * a;
  let k = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (PI * k * k);
}
fn smithLambda(c: f32, a: f32) -> f32 {
  let c2 = max(c * c, 1e-7);
  return 0.5 * (-1.0 + sqrt(1.0 + a * a * (1.0 - c2) / c2));
}
fn schlick(f0: vec3f, c: f32) -> vec3f {
  let m = clamp(1.0 - c, 0.0, 1.0);
  let m2 = m * m;
  return f0 + (vec3f(1.0) - f0) * (m2 * m2 * m);
}
fn fresnelDielectric(cosI: f32, eta: f32) -> f32 {
  let c = clamp(cosI, 0.0, 1.0);
  let s2 = 1.0 - c * c;
  let t2 = 1.0 - s2 / (eta * eta);
  if (t2 <= 0.0) { return 1.0; }
  let ct = sqrt(t2);
  let rs = (c - eta * ct) / (c + eta * ct);
  let rp = (eta * c - ct) / (eta * c + ct);
  return 0.5 * (rs * rs + rp * rp);
}
/** Heitz 2018: visible normals, local frame with z the normal. */
fn sampleVndf(v: vec3f, a: f32, u: vec2f) -> vec3f {
  let vh = normalize(vec3f(a * v.x, a * v.y, v.z));
  let l2 = vh.x * vh.x + vh.y * vh.y;
  let t1 = select(vec3f(1.0, 0.0, 0.0), vec3f(-vh.y, vh.x, 0.0) / sqrt(max(l2, 1e-12)), l2 > 0.0);
  let t2 = cross(vh, t1);
  let r = sqrt(u.x);
  let phi = 2.0 * PI * u.y;
  let p1 = r * cos(phi);
  let s = 0.5 * (1.0 + vh.z);
  let p2 = (1.0 - s) * sqrt(max(0.0, 1.0 - p1 * p1)) + s * r * sin(phi);
  let nh = p1 * t1 + p2 * t2 + sqrt(max(0.0, 1.0 - p1 * p1 - p2 * p2)) * vh;
  return normalize(vec3f(a * nh.x, a * nh.y, max(1e-6, nh.z)));
}

// ── surfaces ─────────────────────────────────────────────────────────────────
struct Surface {
  base: vec3f,
  kind: f32,        // 0 standard, 1 paint, 2 thin glass
  rough: f32,
  metal: f32,
  coat: f32,
  coatRough: f32,
  emission: vec3f,
  flake: f32,
  n: vec3f,         // shading normal
  flakeN: vec3f,
}

struct Lobe { f: vec3f, pdf: f32 }

/** Probabilities of picking the coat, the specular base (or flakes) and the diffuse base. */
fn lobeOdds(s: Surface, nv: f32) -> vec3f {
  let coat = s.coat * fresnelDielectric(nv, 1.5);
  var spec: f32;
  var diff: f32;
  if (s.kind == 1.0) {
    spec = s.flake * (1.0 - coat);
    diff = (1.0 - s.flake) * luminance(s.base) * (1.0 - coat);
  } else {
    let f0 = mix(vec3f(0.04), s.base, s.metal);
    spec = luminance(schlick(f0, nv));
    diff = (1.0 - s.metal) * luminance(s.base) * (1.0 - spec);
    spec = max(spec, 0.08);
  }
  var w = vec3f(select(0.0, max(coat, 0.04), s.coat > 0.0), spec, diff);
  return w / max(w.x + w.y + w.z, 1e-6);
}

fn specLobe(n: vec3f, wo: vec3f, wi: vec3f, a: f32, f0: vec3f) -> Lobe {
  let nl = dot(n, wi);
  let nv = dot(n, wo);
  if (nl <= 0.0 || nv <= 0.0) { return Lobe(vec3f(0.0), 0.0); }
  let h = normalize(wo + wi);
  let nh = max(dot(n, h), 0.0);
  let vh = max(dot(wo, h), 1e-6);
  let d = ggxD(nh, a);
  let lv = smithLambda(nv, a);
  let ll = smithLambda(nl, a);
  let g2 = 1.0 / (1.0 + lv + ll);
  let g1 = 1.0 / (1.0 + lv);
  let f = schlick(f0, vh) * d * g2 / (4.0 * nv);  // already times cos(wi)
  let pdf = g1 * d / (4.0 * nv);
  return Lobe(f, pdf);
}

/** BSDF times the cosine of the incoming angle, and the pdf of sampling wi. */
fn evalBsdf(s: Surface, wo: vec3f, wi: vec3f) -> Lobe {
  let nv = max(dot(s.n, wo), 1e-4);
  let nl = dot(s.n, wi);
  if (nl <= 0.0) { return Lobe(vec3f(0.0), 0.0); }
  let odds = lobeOdds(s, nv);
  var f = vec3f(0.0);
  var pdf = 0.0;
  var below = 1.0;
  if (s.coat > 0.0) {
    let ac = max(s.coatRough * s.coatRough, 2e-4);
    let c = specLobe(s.n, wo, wi, ac, vec3f(0.04));
    f += c.f * s.coat;
    pdf += odds.x * c.pdf;
    // Light reaching the base has crossed the coat twice.
    below = (1.0 - s.coat * fresnelDielectric(nv, 1.5)) * (1.0 - s.coat * fresnelDielectric(nl, 1.5));
  }
  if (s.kind == 1.0) {
    // Metallic flakes: tiny mirrors, each tilted its own way, tinted by the pigment.
    let flakeA = max(s.rough * s.rough, 0.02);
    let fl = specLobe(s.flakeN, wo, wi, flakeA, mix(s.base, vec3f(1.0), 0.06));
    f += fl.f * s.flake * below;
    pdf += odds.y * fl.pdf;
    f += s.base * (1.0 - s.flake) * nl / PI * below;
  } else {
    let a = max(s.rough * s.rough, 2e-4);
    let f0 = mix(vec3f(0.04), s.base, s.metal);
    let sp = specLobe(s.n, wo, wi, a, f0);
    f += sp.f * below;
    pdf += odds.y * sp.pdf;
    // Diffuse light is what the specular layer did not reflect, at both crossings.
    let kd = (1.0 - s.metal) * (1.0 - luminance(schlick(f0, nv))) * (1.0 - luminance(schlick(f0, nl)));
    f += s.base * kd * nl / PI * below;
  }
  pdf += odds.z * nl / PI;
  return Lobe(f, pdf);
}

fn sampleBsdf(s: Surface, wo: vec3f) -> vec3f {
  let nv = max(dot(s.n, wo), 1e-4);
  let odds = lobeOdds(s, nv);
  let r = rand();
  let u = rand2();
  if (r < odds.x) {
    let tb = frame(s.n);
    let v = transpose(tb) * wo;
    let h = tb * sampleVndf(v, max(s.coatRough * s.coatRough, 2e-4), u);
    return reflect(-wo, h);
  }
  if (r < odds.x + odds.y) {
    let n = select(s.n, s.flakeN, s.kind == 1.0);
    let a = select(max(s.rough * s.rough, 2e-4), max(s.rough * s.rough, 0.02), s.kind == 1.0);
    let tb = frame(n);
    let v = transpose(tb) * wo;
    if (v.z <= 0.0) { return reflect(-wo, s.n); }
    let h = tb * sampleVndf(v, a, u);
    return reflect(-wo, h);
  }
  // Cosine-weighted hemisphere.
  let rr = sqrt(u.x);
  let phi = 2.0 * PI * u.y;
  return frame(s.n) * vec3f(rr * cos(phi), rr * sin(phi), sqrt(max(0.0, 1.0 - u.x)));
}

// ── ground ───────────────────────────────────────────────────────────────────
fn hash3(p: vec3f) -> f32 {
  var q = fract(p * 0.3183099 + vec3f(0.1, 0.2, 0.3));
  q *= 17.0;
  return fract(q.x * q.y * q.z * (q.x + q.y + q.z));
}
fn noise3(x: vec3f) -> f32 {
  let i = floor(x);
  var f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3f(1.0, 0.0, 0.0)), f.x), mix(hash3(i + vec3f(0.0, 1.0, 0.0)), hash3(i + vec3f(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash3(i + vec3f(0.0, 0.0, 1.0)), hash3(i + vec3f(1.0, 0.0, 1.0)), f.x), mix(hash3(i + vec3f(0.0, 1.0, 1.0)), hash3(i + vec3f(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}

/** What the noise filter takes the ground's colour to be: without the stones, which it must not smooth. */
var<private> broad: vec3f;

const TURN = mat2x2f(0.8, 0.6, -0.6, 0.8);

/** Smooth noise with no grid showing: three octaves, each turned from the last. */
fn mottle(x: vec2f) -> f32 {
  let b = TURN * x;
  let c = TURN * b;
  return noise3(vec3f(x, 0.5)) * 0.55 + noise3(vec3f(b * 2.7, 3.5)) * 0.3 + noise3(vec3f(c * 7.1, 7.5)) * 0.15;
}

/** The crushed stone nearest a point: which way its middle lies, a number of its own, and how near its rim (1 is on it). */
fn stoneAt(x: vec2f) -> vec4f {
  let g = floor(x);
  var best = vec4f(0.0, 0.0, 0.5, 9.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = g + vec2f(f32(i), f32(j));
      let a = hash3(vec3f(c, 1.0));
      let b = hash3(vec3f(c, 2.0));
      let v = x - c - vec2f(a, b);
      // Six-sided, each turned and stretched its own way: rock breaks into corners.
      let turn = vec2f(cos(a * 40.0), sin(a * 40.0));
      let w = abs(vec2f(dot(v, turn), dot(v, vec2f(-turn.y, turn.x)) * (0.8 + 0.6 * b)));
      let d = max(w.x, w.x * 0.5 + w.y * 0.87) / (0.38 + 0.26 * fract(a * 9.0 + b));
      if (d < best.w) { best = vec4f(v, fract(a * 5.0 + b * 3.0), d); }
    }
  }
  return best;
}

/** How near a point is to a crack: 0 on it. Cracks run where cells two metres wide meet. */
fn crackAt(x: vec2f) -> f32 {
  let g = floor(x);
  var near = 9.0;
  var next = 9.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = g + vec2f(f32(i), f32(j));
      let d = length(x - c - vec2f(hash3(vec3f(c, 4.0)), hash3(vec3f(c, 5.0))));
      if (d < near) { next = near; near = d; } else { next = min(next, d); }
    }
  }
  return next - near;
}

/** Fine is for what the camera sees; scattered light only needs the colour. */
fn groundSurface(p: vec3f, fine: bool) -> Surface {
  var s: Surface;
  s.kind = 0.0;
  s.metal = 0.0;
  s.coat = 0.0;
  s.coatRough = 0.0;
  s.flake = 0.0;
  s.emission = vec3f(0.0);
  s.n = vec3f(0.0, 1.0, 0.0);
  s.flakeN = s.n;
  if (U.scene.x < 0.5) {
    let q = p.xz;
    // Packed red earth: darker grit, pale dust, and low scrub further out.
    let big = mottle(q * 0.35);
    var earth = U.ground.rgb * (0.7 + 0.6 * big);
    let scrub = smoothstep(0.62, 0.7, mottle(q * 0.8 + 40.0)) * smoothstep(20.0, 45.0, length(q));
    earth = mix(earth, vec3f(0.055, 0.06, 0.035), scrub * 0.75);

    // An old asphalt car park, its edge broken up by dust.
    let ragged = (mottle(q * 0.6) - 0.5) * 2.6;
    let outside = max(abs(q.x + 2.0) - 13.0, abs(q.y) - 34.0) + ragged;
    let onPad = 1.0 - smoothstep(-0.25, 0.2, outside);
    let worn = mottle(q * 0.8);

    // Bay lines: one between every two cars and one along their tails.
    let bay = abs(fract((q.y - 1.45) / 2.9 + 0.5) - 0.5) * 2.9;
    let frayed = (mottle(q * 24.0) - 0.5) * 0.02;
    let side = (1.0 - smoothstep(0.048, 0.056, bay + frayed)) * step(abs(q.x), 2.9);
    let across = 1.0 - smoothstep(0.048, 0.056, abs(q.x + 2.9) + frayed);
    var paint = max(side, across) * smoothstep(0.36, 0.5, mottle(q * 5.0 + 9.0));

    // Red dust: at the edge, and in drifts.
    let dust = clamp(smoothstep(0.52, 0.8, mottle(q * 0.45 + 17.0)) * 0.6 + smoothstep(-5.0, 0.0, outside) * 0.7, 0.0, 1.0);
    // Oil dropped where engines stand.
    let bayMiddle = abs(fract(q.y / 2.9 + 0.5) - 0.5) * 2.9;
    let oil = smoothstep(0.55, 0.1, length(vec2f((q.x - 1.2) * 0.8, bayMiddle)) + (mottle(q * 3.0) - 0.5) * 0.7);

    let wear = (0.75 + 0.5 * worn) * (1.0 - 0.55 * oil);
    let white = vec3f(0.5, 0.49, 0.46) * (0.8 + 0.35 * worn);
    broad = mix(mix(vec3f(0.092, 0.089, 0.086) * wear, white, paint * 0.85), earth * 0.9, dust * 0.55);
    broad = mix(earth, broad, onPad);
    s.base = broad;
    s.rough = mix(U.ground.w, mix(mix(0.8, 0.5, oil), 0.62, paint), onPad);
    if (!fine) { return s; }

    let away = length(p - U.camPos.xyz);
    if (onPad > 0.0) {
      // Crushed rock about a centimetre across, standing a little proud of the binder.
      let turned = TURN * q;
      let st = stoneAt(turned / 0.0105);
      let top = 1.0 - smoothstep(0.78, 1.0, st.w);
      let grit = noise3(vec3f(turned * 420.0, 0.5));
      let grey = mix(0.065, 0.23, st.z * st.z) * (0.85 + 0.3 * grit);
      let tint = select(vec3f(1.0, 0.995, 0.985), vec3f(1.14, 0.98, 0.84), fract(st.z * 11.0) > 0.72);
      // Between the stones the binder lies in their shade, the more so the lower the sun.
      let sunk = mix(0.45, 1.0, smoothstep(0.05, 0.7, U.sunDir.y));
      let binder = vec3f(0.05, 0.049, 0.048) * (0.7 + 0.6 * grit) * sunk;
      var asphalt = mix(binder, grey * tint, top) * wear;
      // Paint goes from the tops of the stones first.
      paint *= 1.0 - top * smoothstep(0.55, 0.25, mottle(q * 9.0 + 3.0));
      asphalt = mix(asphalt, white * (0.86 + 0.14 * top), paint * 0.9);
      // Dust settles between the stones first.
      asphalt = mix(asphalt, earth * 0.9, clamp(dust * (0.95 - 0.6 * top), 0.0, 1.0));
      // Cracks, wandering, some of the way.
      let wander = q + (vec2f(mottle(q * 1.6), mottle(q * 1.6 + 31.0)) - 0.5) * 0.9;
      let wide = 0.0065 * smoothstep(0.42, 0.62, mottle(q * 0.55 + 5.0));
      let gap = smoothstep(wide * 0.5, wide, crackAt(wander / 2.3) + (grit - 0.5) * 0.002);
      asphalt *= mix(0.12, 1.0, max(gap, step(wide, 0.0004)));
      s.base = mix(earth, asphalt, onPad);

      // Each stone lies at its own tilt and rounds off at its rim. Far off they are too small to see.
      let lie = (vec2f(fract(st.z * 17.0), fract(st.z * 29.0)) - 0.5) * 0.5;
      let rim = st.xy * smoothstep(0.45, 1.0, st.w) * 1.1;
      let rough = (vec2f(noise3(vec3f(turned * 300.0, 2.5)), noise3(vec3f(turned * 300.0, 6.5))) - 0.5) * 0.35;
      let lean = ((lie + rim) * top + rough) * TURN;
      let k = onPad * (1.0 - 0.55 * paint) / (1.0 + away * away / 150.0);
      s.n = normalize(vec3f(lean.x * k, 1.0, lean.y * k));
      s.rough = mix(s.rough, mix(0.95, s.rough * 0.9, top), onPad);
    }
    if (onPad < 1.0) {
      // Gravel and ruts.
      let e = 0.012;
      let h0 = mottle(q * 30.0);
      let lean = vec2f(mottle((q + vec2f(e, 0.0)) * 30.0) - h0, mottle((q + vec2f(0.0, e)) * 30.0) - h0);
      let k = (1.0 - onPad) * 0.9 / (1.0 + away * away / 300.0);
      s.n = normalize(s.n + vec3f(-lean.x * k, 0.0, -lean.y * k));
      s.base *= mix(1.0, 0.8 + 0.4 * h0, 1.0 - onPad);
    }
  } else {
    // Studio floor: dark sealed concrete.
    let q = vec3f(p.x, 0.0, p.z);
    s.base = U.ground.rgb * (0.85 + 0.3 * noise3(q * 3.0));
    s.rough = U.ground.w * (0.8 + 0.4 * noise3(q * 0.8));
    broad = s.base;
  }
  return s;
}

/** A radome: white glass-fibre panels on a geodesic frame. */
fn domeSurface(p: vec3f, n: vec3f) -> Surface {
  var s: Surface;
  s.kind = 0.0;
  s.metal = 0.0;
  s.coat = 0.0;
  s.coatRough = 0.0;
  s.flake = 0.0;
  s.emission = vec3f(0.0);
  s.rough = 0.45;
  s.n = n;
  s.flakeN = n;
  let lat = asin(clamp(n.y, -1.0, 1.0));
  let lon = atan2(n.z, n.x);
  let seam = min(abs(fract(lat * 9.0) - 0.5), abs(fract(lon * 14.0) - 0.5));
  s.base = vec3f(0.78, 0.77, 0.74) * (0.93 + 0.07 * noise3(p * 0.4)) * mix(0.8, 1.0, smoothstep(0.0, 0.04, seam));
  // Red dust settles on the lower panels.
  s.base = mix(s.base, vec3f(0.5, 0.26, 0.14), smoothstep(0.1, -0.5, n.y) * 0.6);
  return s;
}

/** Which way a field of noise climbs, by finite differences. */
fn climb(p: vec3f) -> vec3f {
  let e = 0.15;
  let h = noise3(p);
  return vec3f(noise3(p + vec3f(e, 0.0, 0.0)) - h, noise3(p + vec3f(0.0, e, 0.0)) - h, noise3(p + vec3f(0.0, 0.0, e)) - h) / e;
}

/** Hide, moulded vinyl, woven cloth and carpet pile: a tilted normal and an uneven colour. */
fn grained(surface: Surface, p: vec3f) -> Surface {
  var s = surface;
  var g = vec3f(0.0);
  if (s.flake < 1.5) {
    // Pebbled leather, a pebble about 2 mm across, over softer creases.
    g = climb(p * 520.0) * 0.11 + climb(p * 190.0) * 0.05;
    s.rough = clamp(s.rough + (noise3(p * 60.0) - 0.5) * 0.12, 0.05, 1.0);
    s.base *= 0.92 + 0.16 * noise3(p * 9.0);
  } else if (s.flake < 2.5) {
    g = climb(p * 900.0) * 0.07;
  } else if (s.flake < 3.5) {
    let q = p * 1500.0;
    g = vec3f(cos(q.x + q.y * 0.4), cos(q.y - q.x * 0.4), cos(q.z + q.y * 0.4)) * 0.05 + climb(p * 45.0) * 0.012;
    s.base *= 0.95 + 0.1 * noise3(p * 7.0);
  } else {
    g = climb(p * 700.0) * 0.6;
    s.base *= 0.45 + 1.1 * noise3(p * 640.0);
  }
  s.n = normalize(s.n - (g - s.n * dot(g, s.n)));
  s.flake = 0.0;
  return s;
}

fn surfaceAt(tri: u32, u: f32, v: f32, p: vec3f) -> Surface {
  let m = u32(geo[tri * 3u].w);
  let m0 = mats[m * 3u];
  let m1 = mats[m * 3u + 1u];
  let m2 = mats[m * 3u + 2u];
  var s: Surface;
  s.base = m0.rgb;
  s.kind = m0.w;
  s.rough = m1.x;
  s.metal = m1.y;
  s.coat = m1.z;
  s.coatRough = m1.w;
  s.emission = m2.rgb * U.scene.z;
  s.flake = m2.w;
  let n0 = shade[tri * 3u].xyz;
  let n1 = shade[tri * 3u + 1u].xyz;
  let n2 = shade[tri * 3u + 2u].xyz;
  s.n = normalize(n0 * (1.0 - u - v) + n1 * u + n2 * v);
  s.flakeN = s.n;
  if (s.kind == 1.0) {
    // Orange peel in the clear coat, too fine to model, shows as a slight waviness.
    let peel = vec3f(noise3(p * 180.0), noise3(p * 180.0 + 17.0), noise3(p * 180.0 + 31.0)) - 0.5;
    s.n = normalize(s.n + peel * 0.006);
    if (s.flake > 0.0) {
      // Each flake, about 40 microns, sits at its own random tilt in the base coat.
      let cell = floor(p * 9000.0);
      let r = vec3f(hash3(cell), hash3(cell + 7.1), hash3(cell + 13.7)) * 2.0 - 1.0;
      s.flakeN = normalize(s.n + r * 0.35);
    }
  } else if (s.kind == 0.0 && s.flake > 0.5) {
    s = grained(s, p);
  }
  return s;
}

// ── lights ───────────────────────────────────────────────────────────────────
fn misPower(a: f32, b: f32) -> f32 {
  let a2 = a * a;
  return a2 / max(a2 + b * b, 1e-20);
}

fn sunPdf() -> f32 { return 1.0 / U.sunL.w; }

/** The sky, and the worn-down ridge that stands between it and the plain. */
fn beyond(dir: vec3f) -> vec3f {
  if (U.scene.x > 0.5 || dir.y > 0.05) { return skyAt(dir); }
  let h = normalize(vec3f(dir.x, 0.0, dir.z));
  let rise = noise3(h * 2.3 + 8.0) * 0.6 + noise3(h * 7.0) * 0.28 + noise3(h * 26.0) * 0.09 + noise3(h * 90.0) * 0.03;
  let crest = 0.002 + 0.034 * smoothstep(0.3, 0.85, rise);
  if (dir.y > crest) { return skyAt(dir); }
  // Gullies turn its face to and from the sun. Twelve kilometres of air wash it out.
  let gully = noise3(vec3f(h.xz * 60.0, dir.y * 260.0)) - 0.5;
  let face = normalize(vec3f(-h.x, 0.75, -h.z) + vec3f(-h.z, 0.0, h.x) * gully * 1.8);
  let lit = U.sunL.rgb * U.sunL.w * max(0.0, dot(face, U.sunDir.xyz)) + PI * skyAt(vec3f(0.0, 1.0, 0.0));
  let air = skyAt(normalize(vec3f(dir.x, 0.02, dir.z)));
  return mix(air, U.ground.rgb * 0.7 * lit / PI, exp(-12000.0 * bitcast<f32>(U.seed.z)));
}

fn sampleCone(axis: vec3f, cosMax: f32, u: vec2f) -> vec3f {
  let c = 1.0 - u.x * (1.0 - cosMax);
  let s = sqrt(max(0.0, 1.0 - c * c));
  let phi = 2.0 * PI * u.y;
  return frame(axis) * vec3f(cos(phi) * s, sin(phi) * s, c);
}

/** Distance to rectangle light i along a ray, or INF. */
fn hitRect(i: u32, o: vec3f, d: vec3f) -> f32 {
  let r = U.rects[i];
  let n = normalize(cross(r.u.xyz, r.v.xyz));
  let dn = dot(d, n);
  if (dn >= 0.0) { return INF; }
  let t = dot(r.corner.xyz - o, n) / dn;
  if (t <= EPS) { return INF; }
  let q = o + d * t - r.corner.xyz;
  let a = dot(q, r.u.xyz) / dot(r.u.xyz, r.u.xyz);
  let b = dot(q, r.v.xyz) / dot(r.v.xyz, r.v.xyz);
  return select(INF, t, a >= 0.0 && a <= 1.0 && b >= 0.0 && b <= 1.0);
}

fn hitDome(i: u32, o: vec3f, d: vec3f) -> f32 {
  let c = U.domes[i];
  let oc = o - c.xyz;
  let b = dot(oc, d);
  let k = dot(oc, oc) - c.w * c.w;
  let disc = b * b - k;
  if (disc < 0.0) { return INF; }
  let s = sqrt(disc);
  let t = -b - s;
  return select(INF, t, t > EPS);
}

fn rectPdf(i: u32, o: vec3f, d: vec3f, t: f32) -> f32 {
  let r = U.rects[i];
  let c = cross(r.u.xyz, r.v.xyz);
  let area = length(c);
  let cosL = abs(dot(d, c / area));
  return t * t / max(cosL * area, 1e-8) / f32(U.rectCount.x);
}

// ── the path ─────────────────────────────────────────────────────────────────
@compute @workgroup_size(8, 8)
fn trace(@builtin(global_invocation_id) id: vec3u) {
  let W = U.size.x;
  let H = U.size.y;
  if (id.x >= W || id.y >= H) { return; }
  let pix = id.y * W + id.x;
  rngState = pcg(pix * 9781u + pcg(U.size.z * 6271u + U.seed.x));

  // Thin-lens camera. Rays spread over two pixels, thickest in the middle, as light does on film:
  // spread evenly over one, bright edges come out as steps. The first goes down the middle,
  // because it tells the noise filter what the pixel is of.
  let u = rand2();
  let tent = select(1.0 - sqrt(2.0 - 2.0 * u), sqrt(2.0 * u) - 1.0, u < vec2f(0.5));
  let jitter = vec2f(0.5) + select(tent, vec2f(0.0), U.size.z == 0u);
  let ndc = vec2f((f32(id.x) + jitter.x) / f32(W) * 2.0 - 1.0, 1.0 - (f32(id.y) + jitter.y) / f32(H) * 2.0);
  let tanHalf = U.camPos.w;
  let aspect = U.camFwd.w;
  var dir = normalize(U.camFwd.xyz + U.camRight.xyz * ndc.x * tanHalf * aspect + U.camUp.xyz * ndc.y * tanHalf);
  var org = U.camPos.xyz;
  if (U.camRight.w > 0.0) {
    let focus = org + dir * (U.camUp.w / dot(dir, U.camFwd.xyz));
    let lu = rand2();
    let lr = sqrt(lu.x) * U.camRight.w;
    let la = 2.0 * PI * lu.y;
    org += U.camRight.xyz * cos(la) * lr + U.camUp.xyz * sin(la) * lr;
    dir = normalize(focus - org);
  }

  var throughput = vec3f(1.0);
  var radiance = vec3f(0.0);
  var bsdfPdf = 0.0;
  var specular = true;   // the previous event was the camera or glass: no MIS
  var gNormal = vec3f(0.0);
  var gDepth = INF;
  var gAlbedo = vec3f(1.0);
  var throughPane = false;
  let bounces = U.size.w;

  for (var bounce = 0u; bounce <= bounces; bounce++) {
    let hit = intersect(org, dir);
    var t = hit.t;
    var onGround = false;
    if (dir.y < 0.0) {
      let tg = -org.y / dir.y;
      // The plain ends where the Earth's curve would hide it, and the studio's floor where it has
      // become the backdrop; past that the sky map holds it.
      let far = length(org.xz + dir.xz * tg);
      if (tg > EPS && tg < t && far < select(4000.0, 60.0, U.scene.x > 0.5)) { t = tg; onGround = true; }
    }
    var dome = -1;
    for (var i = 0u; i < U.seed.y; i++) {
      let td = hitDome(i, org, dir);
      if (td < t) { t = td; dome = i32(i); onGround = false; }
    }
    // Area lights.
    var lamp = -1;
    for (var i = 0u; i < U.rectCount.x; i++) {
      if (bounce == 0u && U.rects[i].radiance.w > 0.5) { continue; }
      let tr = hitRect(i, org, dir);
      if (tr < t) { t = tr; lamp = i32(i); onGround = false; dome = -1; }
    }
    if (lamp >= 0) {
      let L = U.rects[u32(lamp)].radiance.rgb;
      var w = 1.0;
      if (!specular) { w = misPower(bsdfPdf, rectPdf(u32(lamp), org, dir, t)); }
      var add = throughput * L * w;
      if (bounce > 0u) { add = min(add, vec3f(U.scene.w)); }
      radiance += add;
      if (bounce == 0u) { gDepth = t; gNormal = -dir; }
      break;
    }
    if (t >= INF) {
      var L = beyond(dir);
      if (dot(dir, U.sunDir.xyz) > U.sunDir.w && U.sunL.w > 0.0) {
        var w = 1.0;
        if (!specular) { w = misPower(bsdfPdf, sunPdf()); }
        L += U.sunL.rgb * w;
      }
      var add = throughput * L;
      if (bounce > 0u) { add = min(add, vec3f(U.scene.w)); }
      radiance += add;
      if (bounce == 0u) { gDepth = 1e4; gNormal = -dir; gAlbedo = vec3f(1.0); }
      break;
    }

    let p = org + dir * t;
    if (bounce == 0u && U.seed.y > 0u) {
      // Air between the camera and what it sees: the same dust and molecules as the sky.
      let fog = exp(-t * bitcast<f32>(U.seed.z));
      radiance += throughput * (1.0 - fog) * skyAt(normalize(vec3f(dir.x, max(dir.y, 0.015), dir.z)));
      throughput *= fog;
    }
    if (onGround && U.scene.x > 0.5) {
      // The floor curves up into the backdrop: a sweep, with no line where they meet.
      let sweep = smoothstep(5.0, 17.0, length(p.xz));
      radiance += throughput * sweep * skyAt(normalize(vec3f(dir.x, 0.0, dir.z)));
      throughput *= 1.0 - sweep;
    }
    var s: Surface;
    var ng: vec3f;
    if (onGround) {
      s = groundSurface(p, bounce == 0u);
      ng = vec3f(0.0, 1.0, 0.0);
    } else if (dome >= 0) {
      ng = normalize(p - U.domes[u32(dome)].xyz);
      s = domeSurface(p, ng);
    } else {
      let tri = u32(hit.tri);
      s = surfaceAt(tri, hit.u, hit.v, p);
      ng = normalize(cross(geo[tri * 3u + 1u].xyz, geo[tri * 3u + 2u].xyz));
    }
    let wo = -dir;
    // Face everything towards the ray: interiors and thin parts are seen from both sides.
    if (dot(ng, wo) < 0.0) { ng = -ng; }
    if (dot(s.n, ng) < 0.0) { s.n = -s.n; s.flakeN = -s.flakeN; }
    if (dot(s.n, wo) <= 0.0) { s.n = ng; }
    if (dot(s.flakeN, wo) <= 0.0) { s.flakeN = s.n; }

    if (bounce == 0u) {
      gDepth = t;
      gNormal = s.n;
      gAlbedo = max(mix(s.base, vec3f(0.6), s.metal), vec3f(0.03));
      if (onGround) {
        gNormal = ng;
        gAlbedo = broad;
      }
      throughPane = s.kind == 2.0;
      if (throughPane && U.size.z == 0u) {
        // Through a window the filter follows the edges of what is behind it.
        gAlbedo = vec3f(0.5);
        var start = p + dir * EPS * 4.0;
        for (var pane = 0u; pane < 6u; pane++) {
          let behind = intersect(start, dir);
          if (behind.t >= INF) { break; }
          let tri = u32(behind.tri);
          let at = start + dir * behind.t;
          let q = surfaceAt(tri, behind.u, behind.v, at);
          start = at + dir * EPS * 4.0;
          if (q.kind == 2.0) { continue; }
          gDepth = length(at - org);
          gNormal = select(q.n, -q.n, dot(q.n, dir) > 0.0);
          gAlbedo = mix(mix(q.base, vec3f(0.6), q.metal), vec3f(0.5), 0.25);
          break;
        }
      }
    }

    // A lit lamp is seen glowing, through its lens or not; the light it throws comes
    // from the rectangle in front of it, which is sampled directly.
    if (specular && any(s.emission > vec3f(0.0))) {
      // A headlamp's bowl gathers its light forwards: from the side it is only a faint glow round the bulb.
      let beam = select(1.0, 0.03 + pow(abs(dir.x), 14.0), s.metal > 0.9);
      radiance += throughput * s.emission * beam;
    }

    // Thin glass: a reflection, and the rest straight through, both exact.
    if (s.kind == 2.0) {
      let c = abs(dot(s.n, wo));
      let r1 = fresnelDielectric(c, 1.52);
      let rr = r1 + (1.0 - r1) * (1.0 - r1) * r1 / (1.0 - r1 * r1);
      // What the camera sees in a window is worth looking at both ways, however faint the reflection.
      let pr = select(rr, clamp(rr, 0.3, 0.7), bounce == 0u);
      if (rand() < pr) {
        throughput *= rr / pr;
        dir = reflect(dir, s.n);
        org = p + ng * EPS * 4.0;
      } else {
        throughput *= s.base * (1.0 - rr) / (1.0 - pr);
        org = p - ng * EPS * 4.0;
      }
      specular = true;
      continue;
    }
    let pos = p + ng * EPS * 4.0;

    // Direct light: the sun.
    if (U.sunL.w > 0.0 && U.sunDir.y > -0.05) {
      let wi = sampleCone(U.sunDir.xyz, U.sunDir.w, rand2());
      if (dot(wi, ng) > 0.0) {
        let b = evalBsdf(s, wo, wi);
        if (b.pdf > 0.0 || any(b.f > vec3f(0.0))) {
          let vis = transmittance(pos, wi, INF);
          if (any(vis > vec3f(0.0))) {
            let lp = sunPdf();
            let w = misPower(lp, b.pdf);
            var add = throughput * b.f * U.sunL.rgb * vis * w / lp;
            if (bounce > 0u) { add = min(add, vec3f(U.scene.w)); }
            radiance += add;
          }
        }
      }
    }
    // Direct light: one of the softboxes.
    if (U.rectCount.x > 0u) {
      let i = min(u32(rand() * f32(U.rectCount.x)), U.rectCount.x - 1u);
      let r = U.rects[i];
      let u = rand2();
      let q = r.corner.xyz + r.u.xyz * u.x + r.v.xyz * u.y;
      let toL = q - pos;
      let dist = length(toL);
      let wi = toL / dist;
      let c = cross(r.u.xyz, r.v.xyz);
      let area = length(c);
      let cosL = -dot(wi, c / area);
      if (cosL > 0.0 && dot(wi, ng) > 0.0) {
        let b = evalBsdf(s, wo, wi);
        let lp = dist * dist / (cosL * area) / f32(U.rectCount.x);
        let vis = transmittance(pos, wi, dist - EPS * 8.0);
        let w = misPower(lp, b.pdf);
        var add = throughput * b.f * r.radiance.rgb * vis * w / lp;
        if (bounce > 0u) { add = min(add, vec3f(U.scene.w)); }
        radiance += add;
      }
    }

    if (bounce == bounces) { break; }

    // Follow the scattered light.
    let wi = sampleBsdf(s, wo);
    if (dot(wi, ng) <= 0.0) { break; }
    let b = evalBsdf(s, wo, wi);
    if (b.pdf <= 1e-12) { break; }
    throughput *= b.f / b.pdf;
    if (any(throughput > vec3f(1e6))) { break; }
    bsdfPdf = b.pdf;
    specular = false;
    org = pos;
    dir = wi;

    // Russian roulette after the first few bounces.
    if (bounce >= 3u) {
      let q = clamp(luminance(throughput) * 4.0, 0.05, 0.95);
      if (rand() > q) { break; }
      throughput /= q;
    }
  }

  // A sample that went wrong (not a number, or infinite) would spread through the filter.
  // Asked this way round because a compiler may assume that x != x is never true.
  if (!(abs(radiance.x) + abs(radiance.y) + abs(radiance.z) < 1e18)) { radiance = vec3f(0.0); }
  let prev = select(vec4f(0.0), accum[pix], U.size.z > 0u);
  // The sum of the light, and of its brightness squared: the filter needs to know how noisy a pixel is.
  let bright = luminance(radiance);
  accum[pix] = prev + vec4f(radiance, bright * bright);
  if (!(abs(gAlbedo.x) + abs(gAlbedo.y) + abs(gAlbedo.z) < 1e6)) { gAlbedo = vec3f(0.5); }
  let colour = vec4f(clamp(gAlbedo, vec3f(0.03), vec3f(1.0)), 1.0);
  if (U.size.z == 0u) {
    // The filter weighs neighbours by these; one bad value would spoil a whole patch.
    let nn = dot(gNormal, gNormal);
    if (!(nn > 0.25 && nn < 4.0)) { gNormal = -dir; }
    if (!(gDepth >= 0.0)) { gDepth = 1e4; }
    gbuf[pix * 2u] = vec4f(normalize(gNormal), min(gDepth, 1e6));
    gbuf[pix * 2u + 1u] = colour;
  } else if (!throughPane) {
    // A pixel on a shut line sees both the paint and the gap: its colour is their average.
    // With only the first sample's, thin lines came out dotted.
    let mean = gbuf[pix * 2u + 1u];
    gbuf[pix * 2u + 1u] = mean + (colour - mean) / f32(U.size.z + 1u);
  }
}
`;

/**
 * Edge-avoiding a-trous wavelet filter (Dammertz et al. 2010) on the demodulated light,
 * run a few times with a widening step. It stops at edges in depth and normal, and where
 * brightness differs by more than the pixels' own noise explains (the variance guide of
 * SVGF, Schied et al. 2017). A converged pixel has no noise left, so it is left alone.
 */
export const DENOISE = /* wgsl */ `
${UNIFORMS}
@group(0) @binding(0) var<uniform> U: Uniforms;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;
@group(0) @binding(3) var<storage, read> gbuf: array<vec4f>;
@group(0) @binding(4) var<storage, read> accum: array<vec4f>;
@group(0) @binding(5) var<uniform> P: vec4u; // x: step of this pass

const LUMA = vec3f(0.2126, 0.7152, 0.0722);

/** The light at a pixel with its surface's colour taken out, and the variance of its brightness. */
fn lightAt(i: u32, first: bool) -> vec4f {
  if (!first) { return src[i]; }
  let a = accum[i];
  let n = f32(U.size.z + 1u);
  let albedo = max(gbuf[i * 2u + 1u].rgb, vec3f(0.03));
  let mean = a.rgb / n;
  let l = dot(mean, LUMA);
  let k = dot(albedo, LUMA);
  // With one sample there is no telling; take it to be as noisy as it is bright.
  let v = select(max(a.w / n - l * l, 0.0) / max(n - 1.0, 1.0), l * l, n < 2.0);
  let q = vec4f(mean / albedo, v / (k * k));
  if (!(abs(q.x) + abs(q.y) + abs(q.z) + q.w < 1e30)) { return vec4f(0.0); }
  return q;
}

@compute @workgroup_size(8, 8)
fn atrous(@builtin(global_invocation_id) id: vec3u) {
  let W = U.size.x;
  let H = U.size.y;
  if (id.x >= W || id.y >= H) { return; }
  let stepSize = i32(P.x);
  let first = stepSize == 1;
  let i = id.y * W + id.x;
  let c = lightAt(i, first);
  if (U.view.w <= 0.0) { dst[i] = c; return; }
  let g = gbuf[i * 2u];
  // One pixel's variance is itself a guess from a few samples; its neighbours' steady it.
  var noise = 0.0;
  var nsum = 0.0;
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let x = clamp(i32(id.x) + dx, 0, i32(W) - 1);
      let y = clamp(i32(id.y) + dy, 0, i32(H) - 1);
      let j = u32(y) * W + u32(x);
      let w = f32((2 - abs(dx)) * (2 - abs(dy))) * max(0.05, dot(g.xyz, gbuf[j * 2u].xyz));
      noise += lightAt(j, first).w * w;
      nsum += w;
    }
  }
  let lc = dot(c.rgb, LUMA);
  let tolerance = U.view.w * (4.0 * sqrt(noise / nsum) + 0.004 * lc) + 1e-6;
  let kernel = array<f32, 3>(0.375, 0.25, 0.0625);
  var sum = vec3f(0.0);
  var vsum = 0.0;
  var wsum = 0.0;
  for (var dy = -2; dy <= 2; dy++) {
    for (var dx = -2; dx <= 2; dx++) {
      let x = i32(id.x) + dx * stepSize;
      let y = i32(id.y) + dy * stepSize;
      if (x < 0 || y < 0 || x >= i32(W) || y >= i32(H)) { continue; }
      let j = u32(y) * W + u32(x);
      let q = lightAt(j, first);
      let gq = gbuf[j * 2u];
      let h = kernel[abs(dx)] * kernel[abs(dy)];
      let wn = pow(max(0.0, dot(g.xyz, gq.xyz)), 64.0);
      let wz = exp(-abs(g.w - gq.w) / (0.02 * g.w * f32(stepSize) + 1e-4));
      let wc = exp(-abs(lc - dot(q.rgb, LUMA)) / tolerance);
      let w = h * wn * wz * wc;
      if (!(w > 0.0)) { continue; }
      sum += q.rgb * w;
      vsum += q.w * w * w;
      wsum += w;
    }
  }
  if (wsum > 1e-8) {
    dst[i] = vec4f(sum / wsum, vsum / (wsum * wsum));
  } else {
    dst[i] = c;
  }
}
`;

/** Glare: the light every lens scatters a little, from a quarter-size copy. */
export const BLOOM = /* wgsl */ `
${UNIFORMS}
@group(0) @binding(0) var<uniform> U: Uniforms;
@group(0) @binding(1) var<storage, read> src: array<vec4f>;    // full-size final light
@group(0) @binding(2) var<storage, read_write> small: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> tmp: array<vec4f>;
@group(0) @binding(4) var<storage, read> gbuf: array<vec4f>;

fn smallSize() -> vec2u { return vec2u((U.size.x + 3u) / 4u, (U.size.y + 3u) / 4u); }

@compute @workgroup_size(8, 8)
fn down(@builtin(global_invocation_id) id: vec3u) {
  let s = smallSize();
  if (id.x >= s.x || id.y >= s.y) { return; }
  var sum = vec3f(0.0);
  var n = 0.0;
  for (var y = 0u; y < 4u; y++) {
    for (var x = 0u; x < 4u; x++) {
      let px = min(id.x * 4u + x, U.size.x - 1u);
      let py = min(id.y * 4u + y, U.size.y - 1u);
      let i = py * U.size.x + px;
      let v = src[i].rgb * gbuf[i * 2u + 1u].rgb;
      if (abs(v.x) + abs(v.y) + abs(v.z) < 1e18) {
        sum += v;
        n += 1.0;
      }
    }
  }
  small[id.y * s.x + id.x] = vec4f(sum / max(n, 1.0), 1.0);
}

fn glareWeight(k: i32) -> f32 {
  // A wide core and a long, faint tail, as a real lens spreads light.
  let f = f32(k);
  return exp(-f * f / 18.0) + 0.15 * exp(-abs(f) / 6.0);
}

@compute @workgroup_size(8, 8)
fn blurX(@builtin(global_invocation_id) id: vec3u) {
  let s = smallSize();
  if (id.x >= s.x || id.y >= s.y) { return; }
  var sum = vec3f(0.0);
  var wsum = 0.0;
  for (var k = -12; k <= 12; k++) {
    let x = clamp(i32(id.x) + k, 0, i32(s.x) - 1);
    let w = glareWeight(k);
    sum += small[id.y * s.x + u32(x)].rgb * w;
    wsum += w;
  }
  tmp[id.y * s.x + id.x] = vec4f(sum / wsum, 1.0);
}

@compute @workgroup_size(8, 8)
fn blurY(@builtin(global_invocation_id) id: vec3u) {
  let s = smallSize();
  if (id.x >= s.x || id.y >= s.y) { return; }
  var sum = vec3f(0.0);
  var wsum = 0.0;
  for (var k = -12; k <= 12; k++) {
    let y = clamp(i32(id.y) + k, 0, i32(s.y) - 1);
    let w = glareWeight(k);
    sum += tmp[u32(y) * s.x + id.x].rgb * w;
    wsum += w;
  }
  small[id.y * s.x + id.x] = vec4f(sum / wsum, 1.0);
}
`;

/**
 * From physical radiance to the screen: camera exposure, glare, then the AgX tone
 * curve for a standard display, or an extended curve that keeps highlights above
 * white on a display that can show them.
 */
export const PRESENT = /* wgsl */ `
${UNIFORMS}
@group(0) @binding(0) var<uniform> U: Uniforms;
@group(0) @binding(1) var<storage, read> light: array<vec4f>;
@group(0) @binding(2) var<storage, read> gbuf: array<vec4f>;
@group(0) @binding(3) var<storage, read> glare: array<vec4f>;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0);
}

// AgX (Troy Sobotka), the base curve with the usual polynomial fit.
fn agxCurve(x: vec3f) -> vec3f {
  let x2 = x * x;
  let x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
fn agx(c: vec3f) -> vec3f {
  let inset = mat3x3f(
    vec3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051),
    vec3f(0.0784335999999992, 0.878468636469772, 0.0784336),
    vec3f(0.0792237451477643, 0.0791661274605434, 0.879142973793104));
  let outset = mat3x3f(
    vec3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438),
    vec3f(-0.0980208811401368, 1.15190312990417, -0.0980434501171241),
    vec3f(-0.0990297440797205, -0.0989611768448433, 1.15107367264116));
  let minEv = -12.47393;
  let maxEv = 4.026069;
  var v = inset * max(c, vec3f(1e-10));
  v = clamp(log2(v), vec3f(minEv), vec3f(maxEv));
  v = (v - minEv) / (maxEv - minEv);
  v = agxCurve(v);
  v = outset * v;
  return pow(max(v, vec3f(0.0)), vec3f(2.2));
}
fn encodeSrgb(c: vec3f) -> vec3f {
  return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}

@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let x = u32(at.x);
  let y = u32(at.y);
  let i = y * U.size.x + x;
  var c = light[i].rgb * gbuf[i * 2u + 1u].rgb;
  // Glare from the quarter-size copy, sampled bilinearly.
  let sw = (U.size.x + 3u) / 4u;
  let sh = (U.size.y + 3u) / 4u;
  let fx = clamp((f32(x) + 0.5) / 4.0 - 0.5, 0.0, f32(sw - 1u));
  let fy = clamp((f32(y) + 0.5) / 4.0 - 0.5, 0.0, f32(sh - 1u));
  let x0 = u32(fx);
  let y0 = u32(fy);
  let x1 = min(x0 + 1u, sw - 1u);
  let y1 = min(y0 + 1u, sh - 1u);
  let g = mix(mix(glare[y0 * sw + x0].rgb, glare[y0 * sw + x1].rgb, fract(fx)),
              mix(glare[y1 * sw + x0].rgb, glare[y1 * sw + x1].rgb, fract(fx)), fract(fy));
  if (!(abs(c.x) + abs(c.y) + abs(c.z) < 1e30)) { c = vec3f(0.0); }
  if (abs(g.x) + abs(g.y) + abs(g.z) < 1e30) { c = mix(c, g, U.view.y); }
  c *= U.view.x;
  let headroom = U.view.z;
  var out: vec3f;
  if (headroom > 1.0) {
    // Below white the same picture; above it, the light that is there, rolled off at the panel's peak.
    let base = agx(c);
    let over = max(c - vec3f(0.8), vec3f(0.0));
    let extra = (headroom - 1.0) * (1.0 - exp(-over / (headroom - 1.0)));
    out = encodeSrgb(base + extra);
  } else {
    out = encodeSrgb(clamp(agx(c), vec3f(0.0), vec3f(1.0)));
  }
  // Dither away banding in the dark sky.
  let n = fract(sin(dot(at.xy, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5;
  return vec4f(out + n / 255.0, 1.0);
}
`;

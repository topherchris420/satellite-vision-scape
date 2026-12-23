/**
 * The folds a panel falls into when it crumples: two sets of waves with sharp crests,
 * off any axis, and a little unevenness. The skin is pushed into them (Dents.ts) and the
 * Mustang's paint breaks along their crests (paintDamage.ts), so both are written here
 * from the same numbers. `x` is forward, `y` up and `z` right, in metres.
 */
const A = { x: 21, y: 6, bend: 1.4, z: 9 };
const B = { z: 17, y: -13, bend: 1.7, x: 11, at: 2 };
const C = { x: 43, y: 37, z: 29, much: 0.16 };
const HIGH = { a: 0.6, aMid: 0.55, b: 0.5, bMid: 0.5 };

/** How far out of the panel a point is folded, about -0.7 in a valley to 0.7 where two crests meet. */
export function foldAt(x: number, y: number, z: number): number {
  const a = Math.abs(Math.sin(x * A.x + Math.sin(z * A.z) * A.bend + y * A.y));
  const b = Math.abs(Math.sin(z * B.z + Math.sin(x * B.x + B.at) * B.bend + y * B.y));
  return (HIGH.aMid - a) * HIGH.a + (HIGH.bMid - b) * HIGH.b + Math.sin(x * C.x + z * C.z + y * C.y) * C.much;
}

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/**
 * The same folds for a shader, which holds the car in the game's body frame (X left, Y up,
 * Z forward). `muFold` returns the height, and the distance along the panel (m) to the
 * nearest crest of each set of waves; `n` is the panel's normal.
 */
export const FOLDS_GLSL = /* glsl */ `
vec3 muFold( vec3 p, vec3 n ) {
  float x = p.z;
  float y = p.y;
  float z = - p.x;
  float a = sin( x * ${f(A.x)} + sin( z * ${f(A.z)} ) * ${f(A.bend)} + y * ${f(A.y)} );
  float b = sin( z * ${f(B.z)} + sin( x * ${f(B.x)} + ${f(B.at)} ) * ${f(B.bend)} + y * ${f(B.y)} );
  float h = ( ${f(HIGH.aMid)} - abs( a ) ) * ${f(HIGH.a)} + ( ${f(HIGH.bMid)} - abs( b ) ) * ${f(HIGH.b)} + sin( x * ${f(C.x)} + z * ${f(C.z)} + y * ${f(C.y)} ) * ${f(C.much)};
  vec3 ga = vec3( - cos( z * ${f(A.z)} ) * ${f(A.bend * A.z)}, ${f(A.y)}, ${f(A.x)} );
  vec3 gb = vec3( ${f(-B.z)}, ${f(B.y)}, cos( x * ${f(B.x)} + ${f(B.at)} ) * ${f(B.bend * B.x)} );
  ga -= n * dot( ga, n );
  gb -= n * dot( gb, n );
  return vec3( h, abs( a ) / max( length( ga ), 5.0 ), abs( b ) / max( length( gb ), 5.0 ) );
}
`;

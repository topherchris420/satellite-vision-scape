/**
 * Diffuse irradiance on a surface facing (nx, ny, nz), from one channel of a light probe:
 * at `o`, mean radiance, then the mean of radiance × direction.
 *
 * Two bands of spherical harmonics read back linearly, mean + 2 (d · n), go below zero as
 * soon as most of the light comes from one side, as it does near a lamp at night. This is
 * the non-linear reading (after Geomerics): the same where light is nearly even, right in
 * total and at the peak for a single source, and never negative.
 *
 * READ_GLSL is the same function for the shaders, over π.
 */
export function irradiance(
  c: ArrayLike<number>,
  o: number,
  nx: number,
  ny: number,
  nz: number,
): number {
  const mean = c[o];
  if (!(mean > 0)) return 0;
  const x = c[o + 1];
  const y = c[o + 2];
  const z = c[o + 3];
  const size = Math.sqrt(x * x + y * y + z * z);
  const lean = Math.min(size / mean, 0.98);
  const facing = 0.5 + (0.5 * (x * nx + y * ny + z * nz)) / Math.max(size, 1e-9);
  const least = (1 - lean) / (1 + lean);
  const power = 1 + 2 * lean;
  return (
    Math.PI *
    mean *
    (least + (1 - least) * (power + 1) * Math.pow(Math.min(1, Math.max(1e-4, facing)), power))
  );
}

export const READ_GLSL = /* glsl */ `
float pgGiReceived( vec4 probe, vec3 n ) {
  float mean = max( probe.x, 1e-6 );
  float size = length( probe.yzw );
  float lean = min( size / mean, 0.98 );
  float facing = 0.5 + 0.5 * dot( probe.yzw, n ) / max( size, 1e-9 );
  float least = ( 1.0 - lean ) / ( 1.0 + lean );
  float power = 1.0 + 2.0 * lean;
  return mean * ( least + ( 1.0 - least ) * ( power + 1.0 ) * pow( clamp( facing, 1e-4, 1.0 ), power ) );
}
`;

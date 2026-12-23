/**
 * The most light a surface may send to the camera, summed over red, green and blue. The
 * sun's own disc is drawn at about 230 at noon, and a reflection is never brighter than
 * what it reflects.
 *
 * Without a limit a glint off chrome can pass 65,504, the most a half-float picture holds.
 * That one pixel becomes infinite, bloom spreads it across the screen, and the screen goes
 * black. A Mustang whose reflections caught it keeps it until they are drawn again.
 */
export const MOST_LIGHT = 300;

/** GLSL that holds an rgb value to MOST_LIGHT, keeping its colour, and turns an invalid one black. */
export function capLight(rgb: string): string {
  // Asked this way round because a compiler may assume that x != x is never true.
  return /* glsl */ `{
  float clAll = abs( ${rgb}.r ) + abs( ${rgb}.g ) + abs( ${rgb}.b );
  if ( ! ( clAll < ${MOST_LIGHT}.0 ) ) ${rgb} = clAll < 1e30 ? ${rgb} * ( ${MOST_LIGHT}.0 / clAll ) : vec3( 0.0 );
}`;
}

import { FOLDS_GLSL } from "../softbody/folds";

/**
 * What a crash does to painted panels.
 *
 * Enamel is brittle and the steel under it is not: it holds on across a dent and lets go
 * along the crest of a fold, in angular flakes that show grey primer at the edge and metal
 * in the middle. What slides along something else is scraped in streaks that run the way it
 * slid: first the shine goes, then the colour, then the primer. Bumper covers are painted
 * plastic, which bends further before it flakes and is dark underneath.
 *
 * `vWear` is how far the metal under a point has flowed, `vRub` how much it has been dragged
 * along each axis of the car, and `vPlastic` whether there is steel under it at all.
 */
export const DAMAGE_PARS = /* glsl */ `
varying vec3 vRub;
varying float vPlastic;
uniform mat3 normalMatrix;
${FOLDS_GLSL}
/** Angular flakes: x is a number at random for the flake, y how near its edge is (0 at the edge). */
vec2 muShard( vec2 p ) {
  vec2 cell = floor( p );
  float near = 9.0;
  float next = 9.0;
  float id = 0.0;
  for ( int j = -1; j <= 1; j ++ ) for ( int i = -1; i <= 1; i ++ ) {
    vec2 c = cell + vec2( i, j );
    float r = muHash( vec3( c, 3.0 ) );
    float d = length( c + vec2( r, muHash( vec3( c, 8.0 ) ) ) - p );
    if ( d < near ) { next = near; near = d; id = fract( r * 7.31 ); } else if ( d < next ) next = d;
  }
  return vec2( id, next - near );
}
/** Scratches that run along the last axis of p: hairlines among a few broad gouges. */
float muStreak( vec3 p ) {
  return muNoise( vec3( p.xy * 420.0, p.z * 2.2 ) ) * 0.42 + muNoise( vec3( p.xy * 130.0, p.z * 1.3 ) ) * 0.38 + muNoise( vec3( p.xy * 28.0, p.z * 2.0 ) ) * 0.2;
}
`;

/** Runs once per pixel, before the colour is lit. Leaves the masks below for the rest of the shader. */
export const DAMAGE = /* glsl */ `
float muBare = 0.0;
float muPrimer = 0.0;
float muDull = 0.0;
vec3 muCrease = vec3( 0.0 );
float muPixel = length( fwidth( vRest ) );
{
  float bent = smoothstep( 0.05, 0.7, vWear );
  float rubbed = length( vRub );
  if ( bent > 0.0 || rubbed > 0.02 ) {
    vec3 n = normalize( vRestNormal + vec3( 0.0, 1e-5, 0.0 ) );
    vec3 facing = abs( n );
    vec2 flat2 = facing.y > max( facing.x, facing.z ) ? vRest.xz : facing.z > facing.x ? vRest.xy : vRest.zy;
    vec3 fold = muFold( vRest, n );

    // Most of a crest holds. Where it lets go, the paint comes away in a patch, not a line.
    float patchy = muNoise( vRest * 7.0 + 5.0 ) * 0.7 + muNoise( vRest * 23.0 ) * 0.3;
    float crest = min( fold.y, fold.z * 1.3 ) + ( muNoise( vRest * 110.0 ) - 0.5 ) * 0.009;
    float weak = smoothstep( 0.66, 0.88, patchy + 0.08 * bent + 0.2 * rubbed );
    float wide = bent * mix( 1.0, 0.6, vPlastic ) * ( 0.002 + 0.016 * weak ) * smoothstep( 0.0, 0.2, weak ) * smoothstep( 0.08, 0.35, bent );
    vec2 shard = muShard( flat2 * 150.0 + patchy * 3.0 );
    // Flakes smaller than a pixel are drawn as the share of it they take up.
    float far = smoothstep( 0.4, 1.3, muPixel * 150.0 );
    float edge = crest + ( mix( shard.x, 0.5, far ) - 0.5 ) * 0.9 * wide;
    float blur = 1e-5 + muPixel * 0.7;
    float gone = ( 1.0 - smoothstep( wide - blur, wide + blur, edge ) ) * smoothstep( 0.0008, 0.002, wide );
    float metal = ( 1.0 - smoothstep( wide * 0.6 - blur, wide * 0.6 + blur, edge ) ) * smoothstep( 0.003, 0.006, wide );
    float loose = ( 1.0 - smoothstep( wide, wide * 2.2 + 0.004, crest ) ) * smoothstep( 0.002, 0.006, wide );
    // Hairline cracks between the flakes that still hold.
    float crack = ( 1.0 - smoothstep( 0.0, 0.05 + muPixel * 130.0, shard.y ) ) * loose * bent * ( 1.0 - far ) * ( 1.0 - gone );

    // Whatever stands proud is what gets scraped, and each scratch ends where it lifts off.
    vec3 way = vRub * vRub / max( dot( vRub, vRub ), 1e-5 );
    float streak = dot( way, vec3( muStreak( vRest.yzx ), muStreak( vRest.zxy ), muStreak( vRest.xyz ) ) );
    streak = mix( streak, 0.5, smoothstep( 0.004, 0.02, muPixel ) );
    float proud = fold.x * 0.35 * bent + ( muNoise( vRest * vec3( 9.0, 14.0, 9.0 ) ) - 0.5 ) * 0.35;
    float bite = rubbed * ( 1.0 + proud ) + ( streak - 0.5 ) * 2.4;
    float soft = 0.05 + min( muPixel * 12.0, 0.25 );
    float touched = smoothstep( 0.05, 0.3, rubbed );
    muDull = smoothstep( 0.15, 0.6, bite ) * touched;
    float scraped = smoothstep( 0.86 - soft, 0.86 + soft, bite ) * touched;
    float ground = smoothstep( 1.12 - soft, 1.12 + soft, bite ) * touched;
    float worn = rubbed;

    muBare = max( metal, ground );
    muPrimer = max( gone, scraped ) * ( 1.0 - muBare );
    muDull = max( muDull, bent * 0.12 );

    // Colour left behind by whatever it was, and dirt in the valleys.
    float smear = smoothstep( 0.52, 0.7, muStreak( way.x > 0.5 ? vRest.yzx + 3.0 : way.y > 0.5 ? vRest.zxy + 3.0 : vRest.xyz + 3.0 ) ) * worn;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.13, 0.115, 0.1 ), 0.55 * smear );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.05 ), crack * 0.6 );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( mix( 0.11, 0.36, scraped * ( 1.0 - gone ) ) ), vec3( 0.12 ), vPlastic ), muPrimer );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.56, 0.55, 0.53 ) * ( 0.7 + 0.6 * streak ), vec3( 0.028 ), vPlastic ), muBare );
    diffuseColor.rgb *= 1.0 - 0.3 * bent * smoothstep( 0.0, -0.55, fold.x );

    // Creases too fine for the mesh: a few sharp ones in places, not a ripple all over. Their
    // slope is worked out here rather than from pixel to pixel, which would show as steps
    // where the panel is seen edge on.
    float a = vRest.z * 23.0 + sin( vRest.x * 13.0 ) * 1.9 + vRest.y * 17.0 + patchy * 5.0;
    float b = vRest.x * 19.0 - sin( vRest.z * 11.0 + 1.0 ) * 2.1 + vRest.y * 14.0 - patchy * 4.0;
    vec2 ridge = vec2( sin( a ), sin( b ) );
    vec2 sharp = ridge * exp( - 5.0 * abs( ridge ) ) * vec2( smoothstep( 0.42, 0.62, muNoise( vRest * 5.0 + 9.0 ) ), smoothstep( 0.42, 0.62, muNoise( vRest * 5.0 + 21.0 ) ) );
    vec3 slope = sharp.x * vec3( cos( vRest.x * 13.0 ) * 24.7, 17.0, 23.0 ) + sharp.y * vec3( 19.0, 14.0, - cos( vRest.z * 11.0 + 1.0 ) * 23.1 );
    slope -= n * dot( slope, n );
    muCrease = normalMatrix * slope * 0.11 * bent * mix( 1.0, 0.4, vPlastic ) * smoothstep( 0.03, 0.008, muPixel );
  }
}
`;

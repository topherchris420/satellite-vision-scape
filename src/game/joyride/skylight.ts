import * as T from "three";

/**
 * The storm sky is a photographed HDRI (see CREDITS.md beside the file): the
 * upper half of a panorama, turned so its sun stands where the game's does.
 * Light is stored as sqrt(c/(1+c)) per channel, which keeps the sun some
 * twenty times brighter than the clouds in an 8-bit file.
 */
export const SKY_FILE = "/assets/joyride/storm-sky.webp";

export const encodeSky = (c: number) => Math.sqrt(c / (1 + c));
export const decodeSky = (v: number) => (v * v) / (1 - Math.min(v * v, 0.985));
export const DECODE_SKY = `vec3 decodeSky(vec3 v){v*=v;return v/(1.-min(v,vec3(.985)));}`;

/** Null when it cannot be loaded. The drawn sky takes over and the game still starts. */
export async function loadSky(patience = 8000): Promise<T.Texture | null> {
  if (typeof document === "undefined") return null;
  let late: ReturnType<typeof setTimeout> | undefined;
  const wait = new Promise<null>((done) => (late = setTimeout(() => done(null), patience)));
  const load = new T.TextureLoader().loadAsync(SKY_FILE).then(
    (map) => {
      map.colorSpace = T.NoColorSpace;
      map.wrapS = T.RepeatWrapping;
      map.generateMipmaps = false;
      map.minFilter = map.magFilter = T.LinearFilter;
      return map;
    },
    () => null,
  );
  const sky = await Promise.race([load, wait]);
  clearTimeout(late);
  if (!sky) void load.then((map) => map?.dispose());
  return sky;
}

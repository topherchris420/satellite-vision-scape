/** A phone or tablet: driven by thumbs or a hand wide, and given the lighter version of everything. */
export function isPortable(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.innerWidth < 768 || window.matchMedia("(pointer: coarse)").matches;
}

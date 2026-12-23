/** Whether this browser can give the page the graphics context the site is drawn with. */
export function canDraw(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    // Hand it straight back: phones allow only a few at a time.
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return gl !== null;
  } catch {
    return false;
  }
}

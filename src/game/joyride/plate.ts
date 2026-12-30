import * as T from "three";

/** A number plate with the player's own words on it, in the plate's true two-to-one shape. */
export function plateMaterial() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 252;
  const ink = canvas.getContext("2d");
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const material = new T.MeshStandardMaterial({ map, roughness: 0.42, metalness: 0.1 });
  let shown: string | null = null;
  return {
    material,
    write(text: string) {
      if (!ink || text === shown) return;
      shown = text;
      const { width: w, height: h } = canvas;
      ink.fillStyle = "#e9e6dc";
      ink.fillRect(0, 0, w, h);
      ink.strokeStyle = "#1b1b1b";
      ink.lineWidth = 5;
      ink.beginPath();
      ink.roundRect(9, 9, w - 18, h - 18, 12);
      ink.stroke();
      ink.textAlign = "center";
      ink.textBaseline = "middle";
      // Pressed letters: a lit lower edge under the black.
      ink.font = "bold 124px Arial, Helvetica, sans-serif";
      ink.fillStyle = "#fbfaf5";
      ink.fillText(text, w / 2 + 1, 116 + 2.5, 452);
      ink.fillStyle = "#151515";
      ink.fillText(text, w / 2, 116, 452);
      ink.font = "bold 23px Arial, Helvetica, sans-serif";
      ink.fillText("RED CENTRE · FICTION", w / 2, 212);
      const grime = ink.createLinearGradient(0, h * 0.5, 0, h);
      grime.addColorStop(0, "rgba(140,96,60,0)");
      grime.addColorStop(1, "rgba(140,96,60,0.3)");
      ink.fillStyle = grime;
      ink.fillRect(0, 0, w, h);
      map.needsUpdate = true;
    },
    dispose() {
      map.dispose();
      material.dispose();
    },
  };
}

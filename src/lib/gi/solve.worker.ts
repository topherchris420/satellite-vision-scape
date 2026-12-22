import { packVolume } from "./pack";
import type { GiLight, GiScene } from "./scene";
import { solveGi } from "./solve";

export interface GiRequest {
  key: string;
  scene: GiScene;
  light: GiLight;
}

export interface GiReply {
  key: string;
  texels: Uint16Array<ArrayBuffer>;
  open: Float32Array;
  milliseconds: number;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<GiRequest>) => void) | null;
  postMessage(message: GiReply, transfer: Transferable[]): void;
};

scope.onmessage = ({ data }) => {
  const start = performance.now();
  const volume = solveGi(data.scene, data.light);
  const texels = packVolume(data.scene, volume) as Uint16Array<ArrayBuffer>;
  scope.postMessage(
    { key: data.key, texels, open: volume.open, milliseconds: performance.now() - start },
    [texels.buffer],
  );
};

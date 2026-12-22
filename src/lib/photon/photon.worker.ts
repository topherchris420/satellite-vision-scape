/// <reference lib="webworker" />
import { packCar, type PackedCar } from "./scene";
import type { SkyMap } from "./sky";
import { skyFor, type LightingPreset } from "./presets";

export type PhotonRequest =
  | { id: number; kind: "car"; cell: number }
  | { id: number; kind: "sky"; preset: LightingPreset };
export type PhotonReply =
  | { id: number; kind: "car"; car: PackedCar }
  | { id: number; kind: "sky"; sky: SkyMap };

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = ({ data }: MessageEvent<PhotonRequest>) => {
  if (data.kind === "car") {
    const car = packCar(data.cell);
    scope.postMessage({ id: data.id, kind: "car", car } satisfies PhotonReply, [
      car.nodes.buffer,
      car.geo.buffer,
      car.shade.buffer,
    ]);
  } else {
    const sky = skyFor(data.preset);
    scope.postMessage({ id: data.id, kind: "sky", sky } satisfies PhotonReply, [sky.texels.buffer]);
  }
};

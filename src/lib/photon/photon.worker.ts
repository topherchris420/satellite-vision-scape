/// <reference lib="webworker" />
import { loadModel, type ModelFile } from "@/game/vehicles/mustang/model";
import { packCar, type PackedCar } from "./scene";
import type { SkyMap } from "./sky";
import { skyFor, type LightingPreset } from "./presets";

export type PhotonRequest =
  | { id: number; kind: "car"; file: ModelFile }
  | { id: number; kind: "sky"; preset: LightingPreset };
export type PhotonReply =
  | { id: number; kind: "car"; car: PackedCar }
  | { id: number; kind: "sky"; sky: SkyMap }
  | { id: number; kind: "failed"; reason: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const answer = async (data: PhotonRequest) => {
  if (data.kind === "car") {
    const car = packCar(await loadModel(data.file));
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
scope.onmessage = ({ data }: MessageEvent<PhotonRequest>) => {
  answer(data).catch((e: unknown) =>
    scope.postMessage({ id: data.id, kind: "failed", reason: String(e) } satisfies PhotonReply),
  );
};

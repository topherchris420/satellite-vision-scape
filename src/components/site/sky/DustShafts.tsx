import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { DustLightEffect, SHAFT_SAMPLES } from "./sunlight";
import type { QualityTier } from "../SiteScene";

export function DustShafts({ tier }: { tier: QualityTier }) {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const effect = useMemo(
    () => new DustLightEffect(scene, camera, SHAFT_SAMPLES[tier]),
    [scene, camera, tier],
  );
  useEffect(() => () => effect.dispose(), [effect]);
  return <primitive object={effect} dispose={null} />;
}

import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Game } from "@/game/Game";
import { MustangVisual } from "@/game/vehicles/mustang/MustangVisual";

/** Cube face size of the probe, and how far from the camera a Mustang still gets one. */
const FACE = 128;
const REACH = 45;
/** The car has to move this far (m) before its surroundings are captured again. */
const MOVE = 1.5;

/**
 * What the Mustang's paint, chrome and glass reflect: the real surroundings, not
 * only the sky. A cube camera at the nearest Mustang captures the site around it,
 * one face a frame, and the six faces are prefiltered for rough and smooth
 * surfaces alike. A parked car is captured once; a driven one again every
 * metre and a half. Presentation only: it reads the scene and changes nothing in it.
 */
export function MustangReflections({ game, enabled }: { game: Game | null; enabled: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const probe = useMemo(() => {
    const target = new THREE.WebGLCubeRenderTarget(FACE, {
      type: THREE.HalfFloatType,
      generateMipmaps: false,
    });
    const cube = new THREE.CubeCamera(0.35, 900, target);
    return {
      target,
      cube,
      pmrem: new THREE.PMREMGenerator(gl),
      env: null as THREE.WebGLRenderTarget | null,
      car: null as MustangVisual | null,
      face: 0,
      at: new THREE.Vector3(Infinity, 0, 0),
      want: new THREE.Vector3(),
      capturing: false,
      lightKey: "",
    };
  }, [gl]);

  useEffect(
    () => () => {
      probe.car?.setEnvironment(null);
      probe.target.dispose();
      probe.env?.dispose();
      probe.pmrem.dispose();
    },
    [probe],
  );

  useEffect(() => {
    if (!enabled) {
      probe.car?.setEnvironment(null);
      probe.car = null;
      probe.at.set(Infinity, 0, 0);
    }
  }, [enabled, probe]);

  useFrame(({ camera }) => {
    if (!enabled || !game) return;
    // The nearest Mustang to the camera, if any is close enough to see its reflections.
    let best: MustangVisual | null = null;
    let bestD = REACH;
    for (const v of game.vehicles.vehicles) {
      if (!(v.visual instanceof MustangVisual) || !v.visual.root.visible) continue;
      const d = v.visual.root.position.distanceTo(camera.position);
      if (d < bestD) {
        bestD = d;
        best = v.visual;
      }
    }
    if (best !== probe.car) {
      probe.car?.setEnvironment(null);
      probe.car = best;
      probe.face = 0;
      probe.capturing = false;
      probe.at.set(Infinity, 0, 0);
    }
    const car = probe.car;
    if (!car) return;
    // A new environment (time of day) is a reason to look again too.
    const key = scene.environment?.uuid ?? "";
    probe.want.copy(car.root.position).y += 0.85;
    if (!probe.capturing && (probe.want.distanceTo(probe.at) > MOVE || key !== probe.lightKey)) {
      probe.capturing = true;
      probe.face = 0;
      probe.lightKey = key;
      probe.at.copy(probe.want);
      probe.cube.position.copy(probe.want);
      probe.cube.updateMatrixWorld();
      if (probe.cube.coordinateSystem !== gl.coordinateSystem) {
        probe.cube.coordinateSystem = gl.coordinateSystem;
        probe.cube.updateCoordinateSystem();
      }
    }
    if (!probe.capturing) return;

    const face = probe.face;
    const cameras = probe.cube.children as THREE.PerspectiveCamera[];
    const previous = gl.getRenderTarget();
    const xr = gl.xr.enabled;
    gl.xr.enabled = false;
    car.root.visible = false;
    gl.setRenderTarget(probe.target, face);
    gl.clear();
    gl.render(scene, cameras[face]);
    car.root.visible = true;
    gl.setRenderTarget(previous);
    gl.xr.enabled = xr;
    probe.face++;
    if (probe.face === 6) {
      probe.capturing = false;
      probe.env = probe.pmrem.fromCubemap(probe.target.texture, probe.env);
      car.setEnvironment(probe.env.texture, scene.environmentIntensity);
    }
  });
  return null;
}

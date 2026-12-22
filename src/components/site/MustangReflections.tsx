import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Game } from "@/game/Game";
import { MustangVisual } from "@/game/vehicles/mustang/MustangVisual";

/** Cube face size of a probe, and how far from the camera a Mustang still gets one. */
const FACE = 128;
const REACH = 45;
/** The car has to move this far (m) before its surroundings are captured again. */
const MOVE = 1.5;

interface Probe {
  target: THREE.WebGLCubeRenderTarget;
  cube: THREE.CubeCamera;
  env: THREE.WebGLRenderTarget | null;
  face: number;
  at: THREE.Vector3;
  capturing: boolean;
  lightKey: string;
}

function release(probes: Map<MustangVisual, Probe>, car: MustangVisual): void {
  const p = probes.get(car);
  if (!p) return;
  car.setEnvironment(null);
  p.target.dispose();
  p.env?.dispose();
  probes.delete(car);
}

/**
 * What the Mustangs' paint, chrome and glass reflect: the real surroundings, not
 * only the sky. Every Mustang near the camera gets a cube camera at its centre that
 * captures the site around it, one face a frame in all, the car most in view first,
 * prefiltered for rough and smooth surfaces alike. A parked car is captured once; a
 * driven one again every metre and a half. Presentation only: it reads the scene and
 * changes nothing in it.
 */
export function MustangReflections({ game, enabled }: { game: Game | null; enabled: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const state = useMemo(
    () => ({
      pmrem: new THREE.PMREMGenerator(gl),
      probes: new Map<MustangVisual, Probe>(),
      forward: new THREE.Vector3(),
      toCar: new THREE.Vector3(),
      want: new THREE.Vector3(),
    }),
    [gl],
  );

  useEffect(
    () => () => {
      for (const car of [...state.probes.keys()]) release(state.probes, car);
      state.pmrem.dispose();
    },
    [state],
  );

  useEffect(() => {
    if (!enabled) for (const car of [...state.probes.keys()]) release(state.probes, car);
  }, [enabled, state]);

  useFrame(({ camera }) => {
    if (!enabled || !game) return;
    camera.getWorldDirection(state.forward);
    const key = scene.environment?.uuid ?? "";
    let next: { car: MustangVisual; probe: Probe; score: number } | null = null;
    const near = new Set<MustangVisual>();
    for (const v of game.vehicles.vehicles) {
      const car = v.visual;
      if (!(car instanceof MustangVisual) || !car.root.visible) continue;
      state.toCar.copy(car.root.position).sub(camera.position);
      const d = state.toCar.length();
      // A little further to let go than to take hold, so a probe isn't remade at the edge.
      if (d > (state.probes.has(car) ? REACH + 10 : REACH)) continue;
      near.add(car);
      let probe = state.probes.get(car);
      if (!probe) {
        const target = new THREE.WebGLCubeRenderTarget(FACE, {
          type: THREE.HalfFloatType,
          generateMipmaps: false,
        });
        probe = {
          target,
          cube: new THREE.CubeCamera(0.35, 900, target),
          env: null,
          face: 0,
          at: new THREE.Vector3(Infinity, 0, 0),
          capturing: false,
          lightKey: "",
        };
        state.probes.set(car, probe);
      }
      state.want.copy(car.root.position).y += 0.85;
      if (!probe.capturing && (state.want.distanceTo(probe.at) > MOVE || key !== probe.lightKey)) {
        probe.capturing = true;
        probe.face = 0;
        probe.lightKey = key;
        probe.at.copy(state.want);
        probe.cube.position.copy(state.want);
        probe.cube.updateMatrixWorld();
        if (probe.cube.coordinateSystem !== gl.coordinateSystem) {
          probe.cube.coordinateSystem = gl.coordinateSystem;
          probe.cube.updateCoordinateSystem();
        }
      }
      if (!probe.capturing) continue;
      // The car most in the middle of the view, and nearest, is captured first.
      const facing = Math.max(0.05, state.toCar.dot(state.forward) / Math.max(d, 1e-3));
      const score = facing / (1 + d);
      if (!next || score > next.score) next = { car, probe, score };
    }
    for (const car of [...state.probes.keys()]) if (!near.has(car)) release(state.probes, car);
    if (!next) return;

    const { car, probe } = next;
    const cameras = probe.cube.children as THREE.PerspectiveCamera[];
    const previous = gl.getRenderTarget();
    const xr = gl.xr.enabled;
    const shadows = gl.shadowMap.autoUpdate;
    gl.xr.enabled = false;
    // The frame's shadow maps are still good: don't draw them again for every face.
    gl.shadowMap.autoUpdate = false;
    car.root.visible = false;
    gl.setRenderTarget(probe.target, probe.face);
    gl.clear();
    gl.render(scene, cameras[probe.face]);
    car.root.visible = true;
    gl.setRenderTarget(previous);
    gl.xr.enabled = xr;
    gl.shadowMap.autoUpdate = shadows;
    probe.face++;
    if (probe.face === 6) {
      probe.capturing = false;
      probe.env = state.pmrem.fromCubemap(probe.target.texture, probe.env);
      car.setEnvironment(probe.env.texture, scene.environmentIntensity);
    }
  });
  return null;
}

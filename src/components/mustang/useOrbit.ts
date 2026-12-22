import { useEffect, useRef } from "react";
import { DEFAULT_CAMERA, type OrbitCamera } from "@/lib/photon/presets";

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/**
 * Drag to turn round the car, wheel or pinch to come closer. Calls `onChange` with
 * the new camera and whether the viewer is still moving it.
 */
export function useOrbit(
  element: React.RefObject<HTMLElement | null>,
  onChange: (camera: OrbitCamera, moving: boolean) => void,
  initial: OrbitCamera = DEFAULT_CAMERA,
) {
  const camera = useRef<OrbitCamera>({ ...initial, target: [...initial.target] });
  const changed = useRef(onChange);
  changed.current = onChange;

  useEffect(() => {
    const el = element.current;
    if (!el) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const emit = () => {
      changed.current({ ...camera.current, target: [...camera.current.target] }, true);
      clearTimeout(idle);
      idle = setTimeout(
        () => changed.current({ ...camera.current, target: [...camera.current.target] }, false),
        140,
      );
    };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const c = camera.current;
      if (pointers.size === 1) {
        c.yaw += (e.clientX - p.x) * 0.006;
        c.pitch = clamp(c.pitch + (e.clientY - p.y) * 0.004, 0.02, 1.25);
        emit();
      }
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) {
          c.distance = clamp(c.distance * (pinch / d), 2.6, 14);
          emit();
        }
        pinch = d;
      }
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinch = 0;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const c = camera.current;
      c.distance = clamp(c.distance * Math.exp(e.deltaY * 0.001), 2.6, 14);
      emit();
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      clearTimeout(idle);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, [element]);

  return camera;
}

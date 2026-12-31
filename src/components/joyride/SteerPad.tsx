import { useEffect, useRef, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { slide } from "@/game/joyride/touch";

/** Steers by how far the thumb is from the middle. Lifting it, or losing it, straightens up. */
export function SteerPad({ steer }: { steer: (value: number) => void }) {
  const thumb = useRef<number | null>(null);
  const knob = useRef<HTMLElement>(null);

  function turn(e: PointerEvent<HTMLDivElement>) {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const offset = ((e.clientX - left) / width) * 2 - 1;
    const value = slide(offset);
    steer(value);
    e.currentTarget.setAttribute("aria-valuenow", String(Math.round(value * 100)));
    knob.current!.style.left = 50 + Math.max(-1, Math.min(1, offset)) * 34 + "%";
  }
  function release(e: PointerEvent<HTMLDivElement>) {
    if (thumb.current !== e.pointerId) return;
    thumb.current = null;
    steer(0);
    e.currentTarget.setAttribute("aria-valuenow", "0");
    knob.current!.style.left = "50%";
  }
  // A pause takes the pad away from under the thumb, and no event says so.
  useEffect(() => () => steer(0), [steer]);

  return (
    <div
      className="joy-steer"
      role="slider"
      aria-label="Steer"
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={0}
      tabIndex={-1}
      onPointerDown={(e) => {
        // A second finger on the pad does not take the wheel from the first.
        if (thumb.current !== null) return;
        e.preventDefault();
        thumb.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        turn(e);
      }}
      onPointerMove={(e) => {
        if (thumb.current === e.pointerId) turn(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <ChevronLeft aria-hidden />
      <i ref={knob} aria-hidden />
      <ChevronRight aria-hidden />
    </div>
  );
}

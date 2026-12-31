/** How far from the middle a thumb can rest, in half widths of the pad, and where the lock is. */
const REST = 0.08;
const LOCK = 0.85;

/** Steering for a thumb this far from the middle: gentle at first, full before the edge. */
export function slide(offset: number): number {
  const size = Math.min(1, (Math.abs(offset) - REST) / (LOCK - REST));
  return size > 0 ? Math.sign(offset) * size ** 1.3 : 0;
}

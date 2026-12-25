import type { Spot } from './surfaces.ts';

/** A place on the screen, in pixels, and what is drawable there. */
export interface Touch {
  x: number;
  y: number;
  spot: Spot | null;
}

/** Pixels between checks along a fast stroke, so it cannot jump a gap such as a doorway. */
const STRIDE = 6;
/** How closely an edge is found, in pixels. */
const CLOSE = 0.25;

export const sameSurface = (a: Spot | null, b: Spot | null) =>
  a === b || (a !== null && b !== null && a.surface === b.surface && a.room.floor === b.room.floor && a.room.q === b.room.q && a.room.r === b.room.r);

/**
 * Follows the mouse from one place to the next, calling `join` for each spot on the way, with its place on the screen, and `lift`
 * wherever the surface changes. Edges are found exactly, so a line runs right up to a corner and
 * carries on from there on the next wall.
 */
export function trace(from: Touch, to: Touch, pick: (x: number, y: number) => Spot | null, join: (spot: Spot, at: Touch) => void, lift: () => void) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const same = sameSurface(from.spot, to.spot);
  if (length <= (same ? STRIDE : CLOSE)) {
    if (!same) lift();
    if (to.spot) join(to.spot, to);
    return;
  }
  const x = (from.x + to.x) / 2;
  const y = (from.y + to.y) / 2;
  const middle = { x, y, spot: pick(x, y) };
  trace(from, middle, pick, join, lift);
  trace(middle, to, pick, join, lift);
}

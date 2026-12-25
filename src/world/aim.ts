import { SHELVES, VOLUMES } from '../engine/constants.ts';
import { toSlot, typeOf } from '../engine/rooms.ts';
import { against, BOOK, CASE, COMPUTER, WALL_ANGLES } from './plan.ts';
import { signOf, type Walker } from './walk.ts';

export type Aim = { kind: 'book'; slot: number } | { kind: 'computer' } | null;
type Vec = { x: number; y: number; z: number };

/** Far enough for the bottom shelf from a comfortable distance, too short to reach across a gap. */
const REACH = 2.3;

/** What the player is looking at, worked out from the plan rather than the picture. */
export function aimAt(w: Walker, eye: Vec, look: Vec): Aim {
  if (w.flight !== null) return null;
  const sign = signOf(w.kind);
  for (let wall = 0; wall < WALL_ANGLES.length; wall++) {
    const from = against(WALL_ANGLES[wall]!, eye.x * sign, eye.z * sign);
    const toward = against(WALL_ANGLES[wall]!, look.x * sign, look.z * sign);
    if (from.out <= BOOK.face || toward.out >= 0) continue;
    const distance = (BOOK.face - from.out) / toward.out;
    if (distance > REACH) continue;
    const along = from.along + toward.along * distance;
    const height = eye.y + look.y * distance - CASE.bottom;
    const volume = Math.floor((CASE.half - along) / BOOK.width) + 1;
    const shelf = SHELVES - Math.floor(height / CASE.pitch);
    if (volume >= 1 && volume <= VOLUMES && shelf >= 1 && shelf <= SHELVES) return { kind: 'book', slot: toSlot(wall + 1, shelf, volume) };
  }
  if (typeOf(w.kind) !== 'isolated') return null;
  let near = 0;
  let far = REACH;
  const box = [
    [eye.x, look.x, -COMPUTER.halfWidth, COMPUTER.halfWidth],
    [eye.y, look.y, COMPUTER.bottom, COMPUTER.top],
    [eye.z, look.z, -COMPUTER.halfDepth, COMPUTER.halfDepth],
  ] as const;
  for (const [from, step, low, high] of box) {
    if (Math.abs(step) < 1e-9) {
      if (from < low || from > high) return null;
      continue;
    }
    const a = (low - from) / step;
    const b = (high - from) / step;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? { kind: 'computer' } : null;
}

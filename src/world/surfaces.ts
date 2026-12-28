import type { Surface } from '../../server/shared.ts';
import { DOORWAYS, typeOf } from '../engine/rooms.ts';
import {
  against, ARCH, archTop, at, BALCONY, BANDS, bracketBeams, BRACKETS, CASE, CASING, CEILING, CEILING_BEAM, COLUMN, COLUMN_DISTANCE, COMPUTER, CORE, CORNICE, DESK, DOOR_ANGLES, DOOR_HALF,
  DOOR_HEIGHT, DRUMS, FRAME_DEPTH, GATEWAY_HALF, halfSide, KEYS, LANDING_TO, LANTERN, LEG, RISER, SLAB, SPACING, STAIR_END, STAIR_IN, STAR, stepAt, STEPS, STOREY, TREAD_THICKNESS,
  WALL_ANGLES, WALL_IN, WALL_OUT,
} from './plan.ts';
import { signOf, type Walker } from './walk.ts';

/**
 * Where players can draw: walls, floors (with balconies and bridges), ceilings and desks, on top and round the sides. Outside,
 * that is the bare stone and the front of the carved arches, not the bookcases or the lanterns.
 * A place on a surface is two numbers in metres, `u` and `v`:
 *   walls    along the wall, height. Below 0 is the edge of the floor, which shows where stairs come up through it
 *   bridges  distance from the centre of the "+" room that owns it, sideways
 *   the sides of a desk   x or z, height
 *   others   x, z
 */
type Vec = { x: number; y: number; z: number };

export interface Spot {
  surface: Surface;
  /** The room that owns the surface, counted from the one the player is in. */
  room: { floor: number; q: number; r: number };
  u: number;
  v: number;
}

const ANGLES = [0, 60, 120, 180, 240, 300] as const;
const REACH = 2.9;
const CEILING_REACH = 3.6;
/** Once drawing, a line may run further than a player can start one, such as along the next wall. */
const DRAWING_REACH = 5;
/** How far marks float above a surface, so the two never flicker together. */
const LIFT = 0.004;

const UNDER = DESK.height - DESK.top;
/** Upright wood on a desk: the edge of the top, and the panel at each end, which has an inner face too. */
const side = (plane: 0 | 2, at: number, out: 1 | -1, holds: (across: number, y: number) => boolean) => ({ plane, across: plane === 0 ? 2 : 0, at, out, holds }) as const;
const onEnd = (z: number, y: number) => y > 0 && y < DESK.height && Math.abs(z) < (y < UNDER ? DESK.halfDepth - DESK.inset : DESK.halfDepth);
const onEdge = (x: number, y: number) => y > UNDER && y < DESK.height && Math.abs(x) < DESK.halfWidth;
const onLeg = (x: number, y: number) => y > 0 && y < UNDER && Math.abs(x) < DESK.halfWidth && Math.abs(x) > DESK.halfWidth - DESK.leg;
const onInner = (z: number, y: number) => y > 0 && y < UNDER && Math.abs(z) < DESK.halfDepth - DESK.inset;
export const DESK_SIDES = {
  'desk-right': side(0, DESK.halfWidth, 1, onEnd),
  'desk-left': side(0, -DESK.halfWidth, -1, onEnd),
  'desk-front': side(2, DESK.halfDepth, 1, onEdge),
  'desk-back': side(2, -DESK.halfDepth, -1, onEdge),
  'desk-leg-front': side(2, DESK.halfDepth - DESK.inset, 1, onLeg),
  'desk-leg-back': side(2, -(DESK.halfDepth - DESK.inset), -1, onLeg),
  'desk-inner-right': side(0, DESK.halfWidth - DESK.leg, -1, onInner),
  'desk-inner-left': side(0, -(DESK.halfWidth - DESK.leg), 1, onInner),
} as const satisfies Partial<Record<Surface, unknown>>;
export const isDeskSide = (surface: Surface): surface is keyof typeof DESK_SIDES => surface in DESK_SIDES;

/** Sandstone, inside or out. Everything else is grey stone or walnut. */
export const isWall = (surface: Surface) => /^(wall|outer|frame)/.test(surface);
/** How far out an upright stone surface stands. */
const standsAt = (surface: Surface) => (surface.startsWith('wall') ? WALL_IN - LIFT : WALL_OUT + LIFT + (surface.startsWith('frame') ? FRAME_DEPTH : 0));

/** Position and facing of a place on a surface, in the owning room's own directions. */
export function onSurface(surface: Surface, u: number, v: number): [x: number, y: number, z: number] {
  if (surface === 'floor') return [u, LIFT, v];
  if (surface === 'ceiling') return [u, CEILING - LIFT, v];
  if (surface === 'desk') return [u, DESK.height + LIFT, v];
  if (isDeskSide(surface)) {
    const { plane, at: middle, out } = DESK_SIDES[surface];
    const lifted = middle + out * LIFT;
    return plane === 0 ? [lifted, v, u] : [u, v, lifted];
  }
  const index = Number(surface.slice(-1));
  if (surface.startsWith('bridge')) {
    const [x, z] = at(DOOR_ANGLES[index]!, u, v);
    return [x, LIFT, z];
  }
  const [x, z] = at(ANGLES[index]!, standsAt(surface), u);
  return [x, v, z];
}

export function normalOf(surface: Surface): [x: number, y: number, z: number] {
  if (surface === 'ceiling') return [0, -1, 0];
  if (isDeskSide(surface)) {
    const { plane, out } = DESK_SIDES[surface];
    return plane === 0 ? [out, 0, 0] : [0, 0, out];
  }
  if (!isWall(surface)) return [0, 1, 0];
  const [x, z] = at(ANGLES[Number(surface.slice(-1))]!, surface.startsWith('wall') ? -1 : 1, 0);
  return [x, 0, z];
}

/**
 * Whether `u` runs to the right when `v` runs up, seen by someone facing the surface.
 * Where it does not, triangles and flat pictures have to be turned over.
 */
export function isUpright(surface: Surface): boolean {
  const [ox, oy, oz] = onSurface(surface, 0, 0);
  const [ux, uy, uz] = onSurface(surface, 1, 0);
  const [vx, vy, vz] = onSurface(surface, 0, 1);
  const [a, b, c, d, e, f] = [ux - ox, uy - oy, uz - oz, vx - ox, vy - oy, vz - oz];
  const [nx, ny, nz] = normalOf(surface);
  return (b * f - c * e) * nx + (c * d - a * f) * ny + (a * e - b * d) * nz > 0;
}

const isDoor = (angle: number) => (DOOR_ANGLES as readonly number[]).includes(angle);
const inDoorway = (angle: number, along: number, y: number) => isDoor(angle) && Math.abs(along) < DOOR_HALF && y > 0 && y < DOOR_HEIGHT;
const inStrip = (angle: number, x: number, z: number) => {
  const { out, along } = against(angle, x, z);
  return out > STAIR_IN && along + LEG / 2 > LANDING_TO && along + LEG / 2 < STAIR_END;
};

/** The board across the top of a bookcase, which stands out further than the arch. */
const SHELF_TOP = 0.15;
const onShelfTop = (angle: number, y: number) => !isDoor(angle) && y > CASE.top && y < ARCH.spring;
/** The front of the carved arch, on the outside of all six walls. */
const onFrame = (angle: number, along: number, y: number) => {
  const side = Math.abs(along);
  if (side >= GATEWAY_HALF || y <= 0 || onShelfTop(angle, y)) return false;
  return y < ARCH.spring ? side > GATEWAY_HALF - ARCH.ring : y < archTop(along) && (side > GATEWAY_HALF - ARCH.ring || y > archTop(along, ARCH.ring));
};
/** The board over a doorway is a little wider than the posts beside it. */
const inLintel = (along: number, y: number) => Math.abs(along) < DOOR_HALF + CASING.width + CASING.lap && y > DOOR_HEIGHT - 0.01 && y < DOOR_HEIGHT + CASING.top;
/** Two squares, one standing on its corner. */
const onStar = (a: number, b: number) => a + b < STAR.radius || Math.max(a, b) < STAR.radius * Math.SQRT1_2;
/** How far whatever is fixed to the outside of a wall stands out from it, or 0 for bare stone and openings. The same sizes as in parts.ts. */
function standsOut(angle: number, along: number, y: number): number {
  const side = Math.abs(along);
  if (onFrame(angle, along, y)) return FRAME_DEPTH;
  if (y > CORNICE) return y > BANDS.split ? BANDS.limestone : BANDS.jade;
  if (y > ARCH.spring) return onStar(side, Math.abs(y - STAR.y)) ? 0.05 : 0;
  if (isDoor(angle)) {
    if (inLintel(along, y)) return CASING.depth + 0.03;
    return side > DOOR_HALF && side < DOOR_HALF + CASING.width && y < DOOR_HEIGHT ? CASING.depth : 0;
  }
  if (side >= GATEWAY_HALF) return 0;
  if (onShelfTop(angle, y)) return SHELF_TOP;
  return y < CASE.bottom || side > CASE.half ? 0.06 : 0;
}
/** Every beam under the balconies, as the lowest and highest distance out, distance along and height it fills. */
const TIMBER = ANGLES.flatMap((angle) => [
  { angle, beams: BRACKETS.along.flatMap((along) => bracketBeams(WALL_OUT, along)) },
  { angle: angle + 30, beams: bracketBeams(COLUMN_DISTANCE + 0.5, 0) },
]).map(({ angle, beams }) => ({
  angle,
  boxes: beams.map(({ a, b, y, size }) => {
    const [wide, deep] = a[0] === b[0] ? [size / 2, 0] : [0, size / 2];
    return [[a[0] - wide, b[0] + wide], [a[1] - deep, b[1] + deep], [y - size / 2, y + size / 2]] as const;
  }),
}));
/** How far along a line of sight the first beam is, or Infinity. They are too thin to find by stepping along the line. */
function toTimber(e: Vec, d: Vec): number {
  let first = Infinity;
  for (const { angle, boxes } of TIMBER) {
    const from = against(angle, e.x, e.z);
    const toward = against(angle, d.x, d.z);
    const [start, step] = [[from.out, from.along, e.y], [toward.out, toward.along, d.y]];
    for (const box of boxes) {
      let [enter, leave] = [0, Infinity];
      box.forEach(([low, high], k) => {
        const [p, q] = [(low - start[k]!) / step[k]!, (high - start[k]!) / step[k]!];
        if (step[k] === 0) return void (start[k]! > low && start[k]! < high || (leave = -1));
        enter = Math.max(enter, Math.min(p, q));
        leave = Math.min(leave, Math.max(p, q));
      });
      if (enter < leave) first = Math.min(first, enter);
    }
  }
  return first;
}
/** Timber around the inside of a doorway. */
const inCasing = (angle: number, along: number, y: number) => isDoor(angle) && (inLintel(along, y) || (Math.abs(along) < DOOR_HALF + CASING.width && y < DOOR_HEIGHT));
const inBookcase = (angle: number, along: number, y: number) => !isDoor(angle) && Math.abs(along) < CASE.half && y < CASE.top;

/** Walls, frames, stairs, columns, the desk and the computer hide what is behind them. */
function solidAt(x: number, y: number, z: number, isolated: boolean): boolean {
  const reach = Math.max(...ANGLES.map((angle) => against(angle, x, z).out));
  if (reach > WALL_IN && reach < WALL_OUT + SHELF_TOP && y > 0 && y < CEILING) {
    const angle = ANGLES.find((each) => against(each, x, z).out === reach)!;
    const { along } = against(angle, x, z);
    if (reach < WALL_OUT ? !inDoorway(angle, along, y) : reach < WALL_OUT + standsOut(angle, along, y)) return true;
  }
  if (y > BRACKETS.low && reach > STAIR_IN - CEILING_BEAM.depth && reach < STAIR_IN && y > CEILING_BEAM.low) return true;
  if (y > DRUMS[0][1] && y < CEILING) {
    const middle = Math.hypot(x, z);
    if (middle < CORE.radius || DRUMS.some(([radius, low, high]) => middle < radius && y > low && y < high)) return true;
  }
  if (reach > STAIR_IN && reach < WALL_IN) {
    for (let flight = 0; flight < 3; flight++) {
      for (const angle of [WALL_ANGLES[flight]!, WALL_ANGLES[flight]! + 60]) {
        const { out, along } = against(angle, x, z);
        if (out < STAIR_IN || Math.abs(along) > halfSide(out)) continue;
        const step = stepAt(flight, x, z);
        if (step > 0 && step < STEPS && y < step * RISER && y > step * RISER - TREAD_THICKNESS) return true;
      }
    }
  }
  if (reach > WALL_OUT && y < CEILING) {
    for (const angle of ANGLES) {
      const [cx, cz] = at(angle + 30, COLUMN_DISTANCE, 0);
      const middle = Math.hypot(x - cx, z - cz);
      if (COLUMN.some(([radius, low, high]) => middle < radius * 0.99 && y > low && y < high)) return true;
      if (y < LANTERN.low || y > LANTERN.high) continue;
      const { out, along } = against(angle, x, z);
      if (Math.hypot(out - LANTERN.out, Math.abs(along) - LANTERN.along) < LANTERN.radius) return true;
    }
  }
  if (!isolated) return false;
  if (Math.abs(x) < DESK.halfWidth && y < DESK.height) {
    if (y > UNDER ? Math.abs(z) < DESK.halfDepth : Math.abs(x) > DESK.halfWidth - DESK.leg && Math.abs(z) < DESK.halfDepth - DESK.inset) return true;
  }
  return Math.abs(x) < COMPUTER.halfWidth && Math.abs(z) < COMPUTER.halfDepth && y > COMPUTER.bottom && y < COMPUTER.top;
}

/** Whether something solid fills this place, which may be above or below the room: the floors between, and whatever is in the rooms past them. */
function blockedAt(x: number, y: number, z: number, isolated: boolean): boolean {
  if (solidAt(x, y, z, isolated)) return true;
  // The rooms above and below are turned half way round.
  if (y > CEILING) return (y < STOREY && !DOOR_ANGLES.some((angle) => inStrip(angle, x, z))) || solidAt(-x, y - STOREY, -z, false);
  if (y < 0) return (y > -SLAB && !WALL_ANGLES.some((angle) => inStrip(angle, x, z))) || solidAt(-x, y + STOREY, -z, false);
  return false;
}

/**
 * The drawable spot a line of sight lands on, or null if it is out of reach or cannot be drawn on.
 * `drawing` is for a player who has already started.
 */
export function spotAt(w: Walker, eye: Vec, look: Vec, drawing = false): Spot | null {
  // High on a flight, the player's head is already in the room above.
  const up = eye.y > STOREY - 0.15 ? 1 : 0;
  const sign = signOf(w.kind) * (up ? -1 : 1);
  const isolated = up ? false : typeOf(w.kind) === 'isolated';
  const e = { x: eye.x * sign, y: eye.y - up * STOREY, z: eye.z * sign };
  const d = { x: look.x * sign, y: look.y, z: look.z * sign };
  const here = { floor: up, q: 0, r: 0 };
  const point = (t: number) => ({ x: e.x + d.x * t, y: e.y + d.y * t, z: e.z + d.z * t });

  let nearest = Infinity;
  let spot: Spot | null = null;
  const offer = (t: number, found: Spot | null) => {
    if (t <= 0 || t >= nearest) return;
    nearest = t;
    spot = found;
  };

  // Walls: leaving the room from inside, or entering it from the balcony.
  const inside = ANGLES.every((angle) => against(angle, e.x, e.z).out < (WALL_IN + WALL_OUT) / 2);
  let enter = -Infinity;
  let leave = Infinity;
  let side = 0;
  ANGLES.forEach((angle, index) => {
    const from = against(angle, e.x, e.z).out;
    const toward = against(angle, d.x, d.z).out;
    if (inside) {
      const t = (WALL_IN - from) / toward;
      if (toward > 1e-9 && t < leave) [leave, side] = [t, index];
    } else if (Math.abs(toward) > 1e-9) {
      const t = (WALL_OUT - from) / toward;
      if (toward > 0) leave = Math.min(leave, t);
      else if (t > enter) [enter, side] = [t, index];
    } else if (from > WALL_OUT) leave = -Infinity;
  });
  const meets = inside ? leave : enter < leave ? enter : Infinity;
  if (Number.isFinite(meets) && meets > 0) {
    const p = point(meets);
    const { along } = against(ANGLES[side]!, p.x, p.z);
    const angle = ANGLES[side]!;
    // Up or down a stairwell, the wall carries on into the next room. The edge of a floor belongs to the wall above it.
    const past = !inside ? 0 : p.y >= CEILING ? 1 : p.y <= -SLAB ? -1 : 0;
    const beyond = (side + 3) % 6;
    const height = p.y - past * STOREY;
    if (past) {
      // Only the rooms directly above and below the player show their drawings.
      const open = up + past <= 1 && height > -SLAB && height < CEILING && !inDoorway(ANGLES[beyond]!, along, height) && !inCasing(ANGLES[beyond]!, along, height);
      offer(meets, open ? { surface: `wall-${beyond}` as Surface, room: { ...here, floor: up + past }, u: along, v: height } : null);
    } else if (!inDoorway(angle, along, p.y)) {
      const drawable = p.y > (inside ? -SLAB : 0) && p.y < CEILING && (inside ? !inCasing(angle, along, p.y) : !(standsOut(angle, along, p.y) || inBookcase(angle, along, p.y)));
      offer(meets, drawable ? { surface: `${inside ? 'wall' : 'outer'}-${side}` as Surface, room: here, u: along, v: p.y } : null);
    }
  }

  // The front of an arch, which stands out from the wall behind it. From below it looks like part of the wall.
  if (!inside) ANGLES.forEach((angle, index) => {
    const toward = against(angle, d.x, d.z).out;
    if (toward > -1e-9) return;
    const t = (WALL_OUT + FRAME_DEPTH - against(angle, e.x, e.z).out) / toward;
    const p = point(t);
    const { along } = against(angle, p.x, p.z);
    if (onFrame(angle, along, p.y)) offer(t, { surface: `frame-${index}` as Surface, room: here, u: along, v: p.y });
  });

  if (isolated && d.y < 0) {
    const t = (DESK.height - e.y) / d.y;
    const p = point(t);
    if (Math.abs(p.x) < DESK.halfWidth && Math.abs(p.z) < DESK.halfDepth) {
      const keyboard = Math.abs(p.x) < KEYS.halfWidth && p.z > KEYS.from && p.z < KEYS.to;
      offer(t, keyboard ? null : { surface: 'desk', room: here, u: p.x, v: p.z });
    }
  }

  if (isolated) {
    for (const surface of Object.keys(DESK_SIDES) as (keyof typeof DESK_SIDES)[]) {
      const { plane, at: middle, out, holds } = DESK_SIDES[surface];
      const [from, toward] = plane === 0 ? [e.x, d.x] : [e.z, d.z];
      if (toward * out > -1e-9) continue; // seen from behind
      const t = (middle - from) / toward;
      const p = point(t);
      const u = plane === 0 ? p.z : p.x;
      if (holds(u, p.y)) offer(t, { surface, room: here, u, v: p.y });
    }
  }

  if (Math.abs(d.y) > 1e-9) {
    const down = d.y < 0;
    const t = ((down ? 0 : CEILING) - e.y) / d.y;
    const p = point(t);
    const outs = ANGLES.map((angle) => against(angle, p.x, p.z));
    const reach = Math.max(...outs.map(({ out }) => out));
    const facing = outs.findIndex(({ out }) => out === reach);
    const doorway = isDoor(ANGLES[facing]!) && Math.abs(outs[facing]!.along) < DOOR_HALF;
    if (reach < BALCONY) {
      // Wells: stairs arrive through the floor by the walls, and leave through the ceiling by the doorways.
      const well = reach < WALL_IN && (down ? WALL_ANGLES : DOOR_ANGLES).some((angle) => inStrip(angle, p.x, p.z));
      const under = reach >= WALL_IN && reach <= WALL_OUT && !(down && doorway);
      // Overhead, the beam round the room, the bands and the lamp's fitting cover the stone.
      const { out } = outs[facing]!;
      const covered = !down && (
        (reach > STAIR_IN - CEILING_BEAM.depth && reach < STAIR_IN) || Math.hypot(p.x, p.z) < 0.26 || out > BALCONY - 0.18 ||
        (out > WALL_OUT && out < WALL_OUT + BANDS.limestone)
      );
      // From inside, a well is open to the wall behind it.
      if (!(well && inside)) offer(t, well || under || covered ? null : { surface: down ? 'floor' : 'ceiling', room: here, u: p.x, v: p.z });
    } else if (down && doorway && !isolated && reach < SPACING - BALCONY) {
      const door = (DOOR_ANGLES as readonly number[]).indexOf(ANGLES[facing]!);
      const { along } = outs[facing]!;
      const surface = `bridge-${door}` as Surface;
      if (sign === 1) offer(t, { surface, room: here, u: reach, v: along });
      else {
        // A bridge belongs to its "+" room, which sees it from the other end.
        const [q, r] = DOORWAYS[door]!;
        offer(t, { surface, room: { floor: up, q: -q || 0, r: -r || 0 }, u: SPACING - reach, v: -along });
      }
    }
  }

  const found = spot as Spot | null; // TypeScript cannot see the assignments made inside `offer`
  if (!found || nearest > (drawing ? DRAWING_REACH : found.surface === 'ceiling' ? CEILING_REACH : REACH)) return null;
  if (toTimber(e, d) < nearest) return null;
  for (let t = 0.05; t < nearest - 0.03; t += 0.025) {
    const p = point(t);
    if (inside ? blockedAt(p.x, p.y, p.z, isolated) : solidAt(p.x, p.y, p.z, isolated)) return null;
  }
  return found;
}

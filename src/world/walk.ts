import { DOORWAYS, facingOf, kindAfter, typeOf, type RoomKind } from '../engine/rooms.ts';
import {
  against, at, BALCONY, CEILING, COLUMN_DISTANCE, COLUMN_RADIUS, DESK, DOOR_ANGLES, DOOR_HALF, halfSide, LEG, legToWall,
  RISER, SPACING, STAIR_END, STAIR_IN, STAIR_START, stepAt, STEPS, STOREY, TREAD_THICKNESS, WALL_ANGLES, WALL_IN, WALL_OUT,
  type Point,
} from './plan.ts';

/**
 * Walking without a physics engine. The player is always on one of two kinds of surface, a room's
 * floor or one of its three flights, each fenced by line segments. The only ways between them are
 * the two ends of each flight, so there is no edge anywhere to fall from.
 */
export const BODY_RADIUS = 0.25;
export const BODY_HEIGHT = 1.75;
export const EYE_HEIGHT = 1.6;
/** Metres a second. */
export const WALK_SPEED = 3.6;
const JUMP_SPEED = 2.8; // rises 0.4 m, well short of a 1.15 m railing
const GRAVITY = 9.8;
const LONGEST_STEP = 0.08;

export interface Walker {
  kind: RoomKind;
  /** Floors climbed and rooms crossed, in the form Location.steps saves. */
  steps: { floor: number; q: number; r: number };
  /** Position from the centre of the current room. It never grows, so 3D precision never fades. */
  x: number;
  z: number;
  /** Height of the feet above this room's floor. */
  y: number;
  rising: number;
  grounded: boolean;
  /** Flight 0, 1 or 2 leading up from this room, or null on the floor. */
  flight: number | null;
}

export function newWalker(kind: RoomKind): Walker {
  // An isolated room has a desk in the centre, so stand in front of it.
  const z = typeOf(kind) === 'isolated' ? 1.5 * signOf(kind) : 0;
  return { kind, steps: { floor: 0, q: 0, r: 0 }, x: 0, z, y: 0, rising: 0, grounded: true, flight: null };
}

type Segment = readonly [Point, Point];
const line = (angle: number, out: number, from: number, to: number): Segment => [at(angle, out, from), at(angle, out, to)];

function floorFences(isolated: boolean): Segment[] {
  const fences: Segment[] = [];
  for (const angle of WALL_ANGLES) {
    for (const out of [WALL_IN, WALL_OUT, BALCONY]) fences.push(line(angle, out, -halfSide(out), halfSide(out)));
    fences.push(line(angle, STAIR_IN, legToWall(STAIR_START), legToWall(STAIR_END)));
  }
  for (const angle of DOOR_ANGLES) {
    for (const side of [-1, 1]) {
      for (const out of [WALL_IN, WALL_OUT]) fences.push(line(angle, out, side * DOOR_HALF, side * halfSide(out)));
      fences.push([at(angle, WALL_IN, side * DOOR_HALF), at(angle, WALL_OUT, side * DOOR_HALF)]);
      fences.push(line(angle, BALCONY, isolated ? 0 : side * DOOR_HALF, side * halfSide(BALCONY)));
      if (!isolated) fences.push([at(angle, BALCONY, side * DOOR_HALF), at(angle, SPACING - BALCONY, side * DOOR_HALF)]);
    }
  }
  if (isolated) {
    const { halfWidth: w, halfDepth: d } = DESK;
    const corners: Point[] = [[-w, -d], [w, -d], [w, d], [-w, d]];
    corners.forEach((corner, i) => fences.push([corner, corners[(i + 1) % 4]!]));
  }
  return fences;
}

const FLOOR = { bridged: floorFences(false), isolated: floorFences(true) };
const COLUMNS: Point[] = [30, 90, 150, 210, 270, 330].map((angle) => at(angle, COLUMN_DISTANCE, 0));
const FLIGHTS: Segment[][] = WALL_ANGLES.map((angle) => [
  line(angle, WALL_IN, -halfSide(WALL_IN), halfSide(WALL_IN)),
  line(angle + 60, WALL_IN, -halfSide(WALL_IN), halfSide(WALL_IN)),
  line(angle, STAIR_IN, legToWall(STAIR_START), halfSide(STAIR_IN)),
  line(angle + 60, STAIR_IN, -halfSide(STAIR_IN), legToWall(STAIR_END)),
]);

function pushOut(p: { x: number; z: number }, cx: number, cz: number, distance: number) {
  const dx = p.x - cx;
  const dz = p.z - cz;
  const d = Math.hypot(dx, dz);
  if (d >= distance || d === 0) return;
  p.x = cx + (dx / d) * distance;
  p.z = cz + (dz / d) * distance;
}

function collide(p: { x: number; z: number }, fences: Segment[], columns: Point[]) {
  for (let pass = 0; pass < 3; pass++) {
    for (const [[ax, az], [bx, bz]] of fences) {
      const vx = bx - ax;
      const vz = bz - az;
      const t = Math.min(1, Math.max(0, ((p.x - ax) * vx + (p.z - az) * vz) / (vx * vx + vz * vz)));
      pushOut(p, ax + vx * t, az + vz * t, BODY_RADIUS);
    }
    for (const [x, z] of columns) pushOut(p, x, z, COLUMN_RADIUS + BODY_RADIUS);
  }
}

export const signOf = (kind: RoomKind) => (facingOf(kind) === '+' ? 1 : -1);

/** Height of the ground under the player, above this room's floor. */
export function groundUnder(w: Walker): number {
  const sign = signOf(w.kind);
  return w.flight === null ? 0 : stepAt(w.flight, w.x * sign, w.z * sign) * RISER;
}

/** Height of whatever is overhead, above this room's floor. */
export function ceilingOver(w: Walker): number {
  const sign = signOf(w.kind);
  const x = w.x * sign;
  const z = w.z * sign;
  if (w.flight !== null) {
    const step = stepAt(w.flight, x, z);
    const second = against(WALL_ANGLES[w.flight]! + 60, x, z);
    const first = against(WALL_ANGLES[w.flight]!, x, z);
    if (first.out >= second.out || step === stepAt(w.flight, ...at(WALL_ANGLES[w.flight]! + 30, second.out, 0))) return CEILING;
    // Over the second leg is the open well, then the next flight up.
    const above = stepAt((w.flight + 2) % 3, -x, -z);
    return STOREY + Math.max(1, above) * RISER - TREAD_THICKNESS;
  }
  for (let flight = 0; flight < 3; flight++) {
    for (const angle of [WALL_ANGLES[flight]!, WALL_ANGLES[flight]! + 60]) {
      const { out, along } = against(angle, x, z);
      if (out < STAIR_IN || out > WALL_IN || Math.abs(along) > halfSide(out)) continue;
      const step = stepAt(flight, x, z);
      if (step > 0 && step < STEPS) return step * RISER - TREAD_THICKNESS;
    }
  }
  return CEILING;
}

function changeRoom(w: Walker, floor: number, q: number, r: number) {
  w.kind = kindAfter(w.kind, floor, q, r);
  w.steps = { floor: w.steps.floor + floor, q: w.steps.q + q, r: w.steps.r + r };
  w.y -= floor * STOREY;
}

/** Moves between rooms and on and off stairs. World directions never change, only the centre. */
function follow(w: Walker) {
  const sign = signOf(w.kind);
  const x = w.x * sign;
  const z = w.z * sign;
  if (w.flight !== null) {
    const first = against(WALL_ANGLES[w.flight]!, x, z);
    const second = against(WALL_ANGLES[w.flight]! + 60, x, z);
    if (first.out >= second.out) {
      if (first.along + LEG / 2 < STAIR_START) w.flight = null;
    } else if (second.along + LEG / 2 >= STAIR_END) {
      w.flight = null;
      changeRoom(w, 1, 0, 0);
    }
    return;
  }
  for (let wall = 0; wall < 3; wall++) {
    const { out, along } = against(WALL_ANGLES[wall]!, x, z);
    const position = along + LEG / 2;
    if (out <= STAIR_IN || out >= WALL_IN || position < STAIR_START || position >= STAIR_END) continue;
    if (position < (STAIR_START + STAIR_END) / 2) {
      w.flight = wall;
    } else {
      changeRoom(w, -1, 0, 0);
      w.flight = (wall + 1) % 3;
    }
    return;
  }
  if (typeOf(w.kind) === 'isolated') return;
  DOOR_ANGLES.forEach((angle, door) => {
    if (against(angle, x, z).out <= SPACING / 2) return;
    const [dx, dz] = at(angle, SPACING, 0);
    w.x -= dx * sign;
    w.z -= dz * sign;
    const [q, r] = DOORWAYS[door]!;
    changeRoom(w, 0, q * sign, r * sign);
  });
}

/** Advances the player. `dx` and `dz` are the wanted movement in metres. */
export function walk(w: Walker, dx: number, dz: number, seconds: number, jump = false): void {
  const parts = Math.max(1, Math.ceil(Math.hypot(dx, dz) / LONGEST_STEP));
  for (let i = 0; i < parts; i++) {
    const sign = signOf(w.kind);
    const p = { x: (w.x + dx / parts) * sign, z: (w.z + dz / parts) * sign };
    if (w.flight === null) collide(p, FLOOR[typeOf(w.kind)], COLUMNS);
    else collide(p, FLIGHTS[w.flight]!, []);
    w.x = p.x * sign;
    w.z = p.z * sign;
    follow(w);
  }
  const ground = groundUnder(w);
  if (jump && w.grounded) {
    w.rising = JUMP_SPEED;
    w.grounded = false;
  }
  if (w.grounded) {
    w.y = ground;
    return;
  }
  w.rising -= GRAVITY * seconds;
  w.y += w.rising * seconds;
  const highest = ceilingOver(w) - BODY_HEIGHT;
  if (w.y > highest) {
    w.y = Math.max(ground, highest);
    w.rising = Math.min(0, w.rising);
  }
  if (w.y <= ground) {
    w.y = ground;
    w.rising = 0;
    w.grounded = true;
  }
}

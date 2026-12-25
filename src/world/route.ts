import { DOORWAYS, facingOf, kindAfter, typeOf, type RoomKind } from '../engine/rooms.ts';
import { offset } from './neighbourhood.ts';
import { at, bookPlace, BOOK, COMPUTER, DOOR_ANGLES, LEG, SPACING, STAIR_IN, WALL_ANGLES, WALL_IN, WALL_OUT } from './plan.ts';
import { EYE_HEIGHT, walk, type Walker } from './walk.ts';

/**
 * Fast travel. Routes are lines down the middle of real floors, bridges and stairs, so the view
 * passes through nothing. Points are measured from the room where the route's steps are all zero.
 */
export interface Route {
  points: { x: number; z: number }[];
  next: number;
}

/** Where a trip ends: standing at `x`, `z` and looking at `target`. */
export interface Arrival {
  x: number;
  z: number;
  target: { x: number; y: number; z: number };
}

const LANE = (STAIR_IN + WALL_IN) / 2;
/** A loop inside the room, clear of the desk and the stair railings. */
const RING = 2.2;
/** On the balcony, just outside a doorway. */
const OUTSIDE = WALL_OUT + 0.9;
type Steps = Walker['steps'];

class Builder {
  points: Route['points'] = [];
  length = 0;
  constructor(public kind: RoomKind, public steps: Steps, private ring: number) {}

  add(angle: number, out: number, along = 0) {
    const sign = facingOf(this.kind) === '+' ? 1 : -1;
    const centre = offset(this.steps.floor, this.steps.q, this.steps.r);
    const [x, z] = at(angle, out, along);
    const point = { x: centre.x + x * sign, z: centre.z + z * sign };
    const last = this.points.at(-1);
    if (last) this.length += Math.hypot(point.x - last.x, point.z - last.z);
    this.points.push(point);
  }

  private move(floor: number, q: number, r: number) {
    this.kind = kindAfter(this.kind, floor, q, r);
    this.steps = { floor: this.steps.floor + floor, q: this.steps.q + q, r: this.steps.r + r };
  }

  /** Walks round the ring, the shorter way, to an angle that is a multiple of 30. */
  around(to: number) {
    const turn = ((((to - this.ring) % 360) + 540) % 360) - 180;
    for (let done = 0; done <= Math.abs(turn); done += 30) this.add(this.ring + Math.sign(turn) * done, RING);
    this.ring = to;
  }

  up(wall: number) {
    const a = WALL_ANGLES[wall]!;
    this.around(a - 30);
    this.add(a - 60, 2.4, 1.2);
    this.add(a, LANE, -LEG / 2 + 0.1);
    this.add(a, LANE, LEG / 2);
    this.move(1, 0, 0);
    // The room above is turned 180 degrees.
    const b = a + 240;
    this.add(b + 60, LANE, -LEG / 2 + 0.6);
    this.add(b + 60, 2.4, -1.2);
    this.ring = b + 30;
  }

  down(wall: number) {
    const b = WALL_ANGLES[wall]!;
    this.around(b + 30);
    this.add(b + 60, 2.4, -1.2);
    this.add(b + 60, LANE, -LEG / 2 + 0.6);
    this.move(-1, 0, 0);
    const a = WALL_ANGLES[(wall + 1) % 3]!;
    this.add(a, LANE, LEG / 2);
    this.add(a, LANE, -LEG / 2 + 0.1);
    this.add(a - 60, 2.4, 1.2);
    this.ring = a - 30;
  }

  /** Out through a doorway onto the balcony. */
  exit(door: number) {
    this.around(DOOR_ANGLES[door]!);
    this.add(DOOR_ANGLES[door]!, OUTSIDE);
  }

  /** In from the balcony. */
  enter(door: number) {
    this.add(DOOR_ANGLES[door]!, OUTSIDE);
    this.add(DOOR_ANGLES[door]!, RING);
    this.ring = DOOR_ANGLES[door]!;
  }

  /** Over a bridge, from one balcony to the next. */
  bridge(door: number) {
    const sign = facingOf(this.kind) === '+' ? 1 : -1;
    const [q, r] = DOORWAYS[door]!;
    this.add(DOOR_ANGLES[door]!, OUTSIDE);
    this.move(0, q * sign, r * sign);
    this.add(DOOR_ANGLES[door]!, OUTSIDE);
  }

  get angle() {
    return this.ring;
  }

  cross(door: number) {
    const angle = DOOR_ANGLES[door]!;
    const sign = facingOf(this.kind) === '+' ? 1 : -1;
    const [q, r] = DOORWAYS[door]!;
    this.around(angle);
    this.move(0, q * sign, r * sign);
    this.add(angle, RING);
    this.ring = angle;
  }

  /** Stairs first, then anywhere, until the path is long enough. */
  wander(length: number, random: () => number, stairsFirst: boolean) {
    const pick = (n: number) => Math.floor(random() * n);
    let cameBy = -1;
    let stairs = stairsFirst;
    while (this.length < length) {
      if (stairs || typeOf(this.kind) === 'isolated' || random() < 0.25) {
        if (random() < 0.5) this.up(pick(3));
        else this.down(pick(3));
        cameBy = -1;
        stairs = false;
      } else {
        const door = cameBy < 0 ? pick(3) : (cameBy + 1 + pick(2)) % 3;
        this.cross(door);
        cameBy = door;
      }
    }
  }
}

/** Setting off from wherever the player stands inside a room. */
export function departure(w: Walker, length: number, random: () => number = Math.random): Route {
  const sign = facingOf(w.kind) === '+' ? 1 : -1;
  const angle = (Math.atan2(w.z * sign, w.x * sign) * 180) / Math.PI;
  const builder = new Builder(w.kind, w.steps, Math.round(angle / 30) * 30);
  builder.wander(length, random, true);
  return { points: builder.points, next: 0 };
}

/** Speeds for a direct trip, in metres a second. Stairs turn sharply, so they are taken slower. */
export const DIRECT = { flat: 18, stairs: 6 };
/** A place is nearby if walking straight there takes about as long as a far trip, or less. */
export const NEARBY_SECONDS = 12;
/** Nothing further than this many rooms or floors can be reached in that time. */
export const NEARBY_STEPS = 16;
/** Least time any trip needs for each floor and each bridge. Keeps the search pointed at its goal. */
const LEAST = { floor: 8 / DIRECT.stairs, bridge: (SPACING - 2 * OUTSIDE) / DIRECT.flat };

interface Stop {
  kind: RoomKind;
  steps: Steps;
  /** Outside this doorway, or inside at `ring` when null. */
  door: number | null;
  ring: number;
  seconds: number;
  /** Seconds so far, plus the least the rest could take. */
  hope: number;
  points: Route['points'];
  before: Stop | null;
  done: boolean;
}

/**
 * The quickest way on foot to somewhere nearby, over real floors, bridges and stairs, or null if it
 * is too far. `apart` is the number of floors and rooms to cross.
 */
export function direct(w: Walker, apart: Steps, slot?: number): Route | null {
  const goal = { floor: w.steps.floor + apart.floor, q: w.steps.q + apart.q, r: w.steps.r + apart.r };
  const least = (s: Steps) => {
    const q = goal.q - s.q;
    const r = goal.r - s.r;
    return Math.abs(goal.floor - s.floor) * LEAST.floor + ((Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2) * LEAST.bridge;
  };
  const centre = offset(w.steps.floor, w.steps.q, w.steps.r);
  const sign = facingOf(w.kind) === '+' ? 1 : -1;
  const facing = Math.round((Math.atan2(w.z * sign, w.x * sign) * 180) / Math.PI / 30) * 30;
  const start: Stop = { kind: w.kind, steps: w.steps, door: null, ring: facing, seconds: 0, hope: least(w.steps), points: [{ x: centre.x + w.x, z: centre.z + w.z }], before: null, done: false };

  const open: Stop[] = [start];
  const settled = new Set<string>();
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i]!.hope < open[best]!.hope) best = i;
    const here = open[best]!;
    open[best] = open.at(-1)!;
    open.pop();
    if (here.hope > NEARBY_SECONDS) return null;
    if (here.done) {
      const legs: Route['points'][] = [];
      for (let stop: Stop | null = here; stop; stop = stop.before) legs.push(stop.points);
      const points = legs.reverse().flat().filter((p, i, all) => !i || Math.hypot(p.x - all[i - 1]!.x, p.z - all[i - 1]!.z) > 0.01);
      return { points, next: 1 };
    }
    const id = `${here.steps.floor},${here.steps.q},${here.steps.r},${here.door ?? `in${((here.ring % 360) + 360) % 360}`}`;
    if (settled.has(id)) continue;
    settled.add(id);

    const go = (move: (b: Builder) => void, door: number | null, speed: number, done = false) => {
      const b = new Builder(here.kind, here.steps, here.ring);
      move(b);
      const from = here.points.at(-1)!;
      const seconds = here.seconds + (b.length + Math.hypot(b.points[0]!.x - from.x, b.points[0]!.z - from.z)) / speed;
      open.push({ kind: b.kind, steps: b.steps, door, ring: b.angle, seconds, hope: seconds + (done ? 0 : least(b.steps)), points: b.points, before: here, done });
    };
    const there = least(here.steps) === 0;
    if (here.door !== null) {
      const door = here.door;
      if (there && slot !== undefined) {
        const { angle, along } = bookPlace(slot);
        const side = [1, -1].find((s) => (((angle + s * 60 - DOOR_ANGLES[door]!) % 360) + 360) % 360 === 0);
        if (side) go((b) => {
          b.add(angle + side * 30, 6.7);
          b.add(angle, WALL_OUT + 1, along);
        }, null, DIRECT.flat, true);
      }
      go((b) => b.enter(door), null, DIRECT.flat);
      if (typeOf(here.kind) === 'bridged') go((b) => b.bridge(door), door, DIRECT.flat);
      continue;
    }
    if (there && slot === undefined) go((b) => {
      const isolated = typeOf(here.kind) === 'isolated';
      b.around(isolated ? 90 : here.ring);
      if (isolated) b.add(90, 1.2);
      else b.add(0, 0);
    }, null, DIRECT.flat, true);
    for (const i of [0, 1, 2]) {
      go((b) => b.exit(i), i, DIRECT.flat);
      go((b) => b.up(i), null, DIRECT.stairs);
      go((b) => b.down(i), null, DIRECT.stairs);
    }
  }
  return null;
}

/** The spot in a room where a trip should end: at the book, at the computer, or in the centre. */
export function arrivalSpot(kind: RoomKind, slot?: number): Arrival {
  const sign = facingOf(kind) === '+' ? 1 : -1;
  const turn = ([x, z]: readonly [number, number]) => ({ x: x * sign, z: z * sign });
  if (slot !== undefined) {
    const { angle, along, bottom } = bookPlace(slot);
    return { ...turn(at(angle, WALL_OUT + 1, along)), target: { ...turn(at(angle, BOOK.face, along)), y: bottom + BOOK.height / 2 } };
  }
  if (typeOf(kind) === 'isolated') return { ...turn([0, 1.2]), target: { x: 0, y: (COMPUTER.bottom + COMPUTER.top) / 2, z: 0 } };
  return { x: 0, z: 0, target: { ...turn(at(DOOR_ANGLES[0], 5, 0)), y: EYE_HEIGHT } };
}

/**
 * Coming in to a room. Wanders outward from the destination and plays it backward, which gives a
 * real route that ends in exactly the right place. `start` is the room and spot to begin from.
 */
export function approach(kind: RoomKind, slot: number | undefined, length: number, random: () => number = Math.random) {
  const zero = { floor: 0, q: 0, r: 0 };
  let ring = typeOf(kind) === 'isolated' ? 90 : 0;
  const builder = new Builder(kind, zero, ring);
  if (slot === undefined) {
    if (typeOf(kind) === 'isolated') builder.add(90, 1.2);
    else builder.add(0, 0);
  } else {
    const { angle, along } = bookPlace(slot);
    // Leave by the doorway on the nearer side, round the outside of the column.
    const side = along >= 0 ? 1 : -1;
    const door = angle + side * 60;
    builder.add(angle, WALL_OUT + 1, along);
    builder.add(angle + side * 30, 6.7);
    builder.add(door, WALL_OUT + 0.9);
    ring = door;
    Object.assign(builder, { ring });
  }
  builder.wander(length, random, false);
  const points = builder.points.reverse();
  const centre = offset(builder.steps.floor, builder.steps.q, builder.steps.r);
  return {
    route: { points, next: 1 } satisfies Route,
    start: { kind: builder.kind, steps: builder.steps, x: points[0]!.x - centre.x, z: points[0]!.z - centre.z },
    length: builder.length,
  };
}

/** Metres left to the end of the route. */
export function remaining(route: Route, w: Walker): number {
  const centre = offset(w.steps.floor, w.steps.q, w.steps.r);
  let from = { x: centre.x + w.x, z: centre.z + w.z };
  let total = 0;
  for (let i = route.next; i < route.points.length; i++) {
    total += Math.hypot(route.points[i]!.x - from.x, route.points[i]!.z - from.z);
    from = route.points[i]!;
  }
  return total;
}

/** Moves the player along the route on real ground. Returns true when it has ended. */
export function follow(route: Route, w: Walker, metres: number): boolean {
  let left = metres;
  while (left > 1e-6 && route.next < route.points.length) {
    const centre = offset(w.steps.floor, w.steps.q, w.steps.r);
    const dx = route.points[route.next]!.x - centre.x - w.x;
    const dz = route.points[route.next]!.z - centre.z - w.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.02) {
      route.next++;
      continue;
    }
    const step = Math.min(left, distance);
    walk(w, (dx / distance) * step, (dz / distance) * step, 0);
    left -= step;
  }
  return route.next >= route.points.length;
}

/**
 * One frame of a direct trip: speeds up, slows for stairs and the end, and turns the view at a
 * comfortable rate. While the view is still swinging round, the player only creeps.
 */
export function glide(route: Route, w: Walker, now: { speed: number; yaw: number }, seconds: number) {
  const ahead = lookAhead(route, w, 3);
  let { speed, yaw } = now;
  let top: number = w.flight === null ? DIRECT.flat : DIRECT.stairs;
  if (ahead) {
    const off = turnBetween(yaw, Math.atan2(-ahead.x, -ahead.z));
    const most = FASTEST_TURN * seconds;
    yaw += Math.min(most, Math.max(-most, off * (1 - Math.exp(-6 * seconds))));
    top *= Math.max(0.12, Math.cos(Math.min(Math.PI / 2, Math.abs(off) * 0.8)));
  }
  speed = speed < top ? Math.min(top, speed + 14 * seconds) : top + (speed - top) * Math.exp(-8 * seconds);
  speed = Math.min(speed, Math.sqrt(18 * remaining(route, w)) + 0.3);
  return { speed, yaw, ended: follow(route, w, speed * seconds) };
}

/** Radians a second. */
const FASTEST_TURN = (230 * Math.PI) / 180;
/** The shorter way round from one heading to another. */
export const turnBetween = (from: number, to: number) => ((((to - from) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** Direction, relative to the player, of the point this many metres further along. */
export function lookAhead(route: Route, w: Walker, metres: number): { x: number; z: number } | null {
  const centre = offset(w.steps.floor, w.steps.q, w.steps.r);
  const here = { x: centre.x + w.x, z: centre.z + w.z };
  let from = here;
  let left = metres;
  for (let i = route.next; i < route.points.length; i++) {
    const to = route.points[i]!;
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    if (distance >= left) {
      const t = left / distance;
      return { x: from.x + (to.x - from.x) * t - here.x, z: from.z + (to.z - from.z) * t - here.z };
    }
    left -= distance;
    from = to;
  }
  return null;
}

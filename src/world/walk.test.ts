import { describe, expect, it } from 'vitest';
import { generator } from '../engine/random.ts';
import { facingOf, typeOf, type RoomKind } from '../engine/rooms.ts';
import { against, at, BALCONY, DOOR_ANGLES, DOOR_HALF, DOOR_HEIGHT, LEG, RISER, SPACING, STAIR_IN, stepAt, STOREY, TREAD_THICKNESS, WALL_ANGLES, WALL_IN } from './plan.ts';
import { BODY_HEIGHT, ceilingOver, groundUnder, newWalker, walk, WALK_SPEED, type Walker } from './walk.ts';

const kinds: RoomKind[] = [0, 1, 2].flatMap((remainder) => [{ remainder, odd: false }, { remainder, odd: true }]);
const bridged = kinds.filter((k) => typeOf(k) === 'bridged');
const FRAME = 1 / 60;
const sign = (w: Walker) => (facingOf(w.kind) === '+' ? 1 : -1);

/** Walks toward a point given as in plan.ts, in the current room's own directions. */
function goTo(w: Walker, angle: number, out: number, along: number, done: () => boolean = () => false) {
  const s = sign(w);
  const [x, z] = at(angle, out, along).map((v) => v * s) as [number, number];
  for (let i = 0; i < 600 && !done(); i++) {
    const dx = x - w.x;
    const dz = z - w.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return;
    const step = Math.min(d, WALK_SPEED * FRAME);
    walk(w, (dx / d) * step, (dz / d) * step, FRAME);
  }
  if (!done()) throw new Error(`never arrived: ${JSON.stringify(w)}`);
}

const LANE = (STAIR_IN + WALL_IN) / 2;

function climb(w: Walker, wall: number) {
  const angle = WALL_ANGLES[wall]!;
  const floor = w.steps.floor;
  [w.x, w.z] = at(angle - 60, 2.4, 1.2).map((v) => v * sign(w)) as [number, number]; // clear of the desk
  goTo(w, angle, LANE, -LEG / 2 + 0.1);
  goTo(w, angle, LANE, LEG / 2);
  expect(w.y).toBeCloseTo(12 * RISER, 5);
  goTo(w, angle + 60, LANE, LEG / 2 + 0.1, () => w.steps.floor === floor + 1);
}

function descend(w: Walker, wall: number) {
  const angle = WALL_ANGLES[wall]!;
  const floor = w.steps.floor;
  goTo(w, angle + 60, LANE, -LEG / 2 + 0.6); // step clear of the stairwell first
  goTo(w, angle, LANE, LEG / 2 + 0.05);
  goTo(w, angle, LANE, 0, () => w.steps.floor === floor - 1);
  const below = WALL_ANGLES[w.flight!]!;
  goTo(w, below + 60, LANE, -LEG / 2);
  goTo(w, below, LANE, -LEG / 2, () => w.flight === null);
}

describe('stairs', () => {
  it('climb exactly one floor from every wall of every kind of room, and come back down', () => {
    for (const kind of kinds) for (let wall = 0; wall < 3; wall++) {
      const w = newWalker(kind);
      climb(w, wall);
      expect(w).toMatchObject({ steps: { floor: 1, q: 0, r: 0 }, flight: null, y: 0 });
      expect(w.kind.odd).toBe(!kind.odd);
      descend(w, wall === 0 ? 2 : wall - 1);
      expect(w).toMatchObject({ steps: { floor: 0, q: 0, r: 0 }, flight: null, y: 0, kind });
    }
  });
  it('are on the left going up and on the right going down, from any doorway', () => {
    for (const door of [0, 120, 240]) {
      const left = WALL_ANGLES.indexOf(((door + 60) % 360) as 60);
      const right = WALL_ANGLES.indexOf(((door + 300) % 360) as 60);
      expect(stepAt(left, ...at(door + 60, LANE, -LEG / 2 + 0.6))).toBe(1);
      const w = newWalker({ remainder: 1, odd: false });
      [w.x, w.z] = at(door + 300, LANE, LEG / 2 + 0.05);
      goTo(w, door + 300, LANE, 0, () => w.steps.floor !== 0);
      expect([right >= 0, w.steps.floor]).toEqual([true, -1]);
    }
  });
  it('leave room to stand everywhere on a flight, and above the doorway', () => {
    let lowest = Infinity;
    const w = newWalker({ remainder: 1, odd: false });
    w.flight = 0;
    for (let turn = 0; turn < 2; turn++) for (let along = -LEG / 2; along <= LEG / 2; along += 0.01) for (const out of [STAIR_IN + 0.25, WALL_IN - 0.25]) {
      [w.x, w.z] = at(WALL_ANGLES[0] + 60 * turn, out, along);
      const step = stepAt(0, w.x, w.z);
      if (step > 0 && step < 25) lowest = Math.min(lowest, ceilingOver(w) - groundUnder(w));
    }
    let door = Infinity;
    for (let s = -DOOR_HALF; s <= DOOR_HALF; s += 0.01) door = Math.min(door, stepAt(0, ...at(120, LANE, s)) * RISER - TREAD_THICKNESS);
    const landing = 12 * RISER - TREAD_THICKNESS;
    console.log(`headroom: stairs ${lowest.toFixed(2)} m, doorway ${door.toFixed(2)} m, under landing ${landing.toFixed(2)} m`);
    expect(Math.min(lowest, landing)).toBeGreaterThan(BODY_HEIGHT + 0.15);
    expect(door).toBeGreaterThan(DOOR_HEIGHT);
  });
});

describe('bridges and edges', () => {
  it('cross to the right neighbour and back', () => {
    for (const kind of bridged) for (const angle of DOOR_ANGLES) {
      const w = newWalker(kind);
      goTo(w, angle, SPACING / 2 + 1, 0, () => w.steps.q !== 0 || w.steps.r !== 0);
      expect(typeOf(w.kind)).toBe('bridged');
      expect(sign(w)).toBe(facingOf(kind) === '+' ? -1 : 1);
      goTo(w, angle, 0, 0);
      goTo(w, angle, SPACING / 2 + 1, 0, () => w.steps.q === 0 && w.steps.r === 0);
      expect(w.kind).toEqual(kind);
    }
  });
  it('no jump clears a railing, and jumps land back on the floor', () => {
    for (const kind of kinds) for (let angle = 0; angle < 360; angle += 7) {
      const w = newWalker(kind);
      if (angle % 120 < 25 || angle % 120 > 95) goTo(w, Math.round(angle / 120) * 120, BALCONY - 0.6, 0);
      let highest = 0;
      for (let i = 0; i < 240; i++) {
        walk(w, Math.cos(angle) * 0.05, Math.sin(angle) * 0.05, FRAME, true);
        highest = Math.max(highest, w.flight === null ? w.y : 0);
        expect(inside(w)).toBe(true);
      }
      expect(highest).toBeLessThan(0.5);
    }
  });
});

/** True if the player stands somewhere the building actually has a surface. */
function inside(w: Walker): boolean {
  const x = w.x * sign(w);
  const z = w.z * sign(w);
  if (w.flight !== null) {
    return [0, 60].some((turn) => {
      const { out } = against(WALL_ANGLES[w.flight!]! + turn, x, z);
      return out > STAIR_IN && out < WALL_IN;
    });
  }
  const furthest = Math.max(...[0, 60, 120, 180, 240, 300].map((angle) => against(angle, x, z).out));
  if (furthest < BALCONY) return true;
  return typeOf(w.kind) === 'bridged' && DOOR_ANGLES.some((angle) => {
    const { out, along } = against(angle, x, z);
    return out <= SPACING / 2 + 0.1 && Math.abs(along) < DOOR_HALF;
  });
}

describe('long walks', () => {
  it.each([1, 2, 3, 4, 5, 6])('ten careless minutes never escape or get stuck (walk %i)', (seed) => {
    const next = generator([seed, 0, 0, 0]);
    const w = newWalker(kinds[seed - 1]!);
    const rooms = new Set<string>();
    let heading = 0;
    let stillFor = 0;
    let longestStill = 0;
    for (let i = 0; i < 600 * 60; i++) {
      if (next() % 90 === 0) heading = (next() % 6283) / 1000;
      const before = { ...w };
      walk(w, Math.cos(heading) * WALK_SPEED * FRAME, Math.sin(heading) * WALK_SPEED * FRAME, FRAME, next() % 200 === 0);
      if (!inside(w) || w.y < groundUnder(w) - 1e-6 || w.y > STOREY + 0.41) throw new Error(`escaped: ${JSON.stringify({ before, w })}`);
      const still = w.kind === before.kind && Math.hypot(w.x - before.x, w.z - before.z) < 0.002;
      stillFor = still ? stillFor + 1 : 0;
      longestStill = Math.max(longestStill, stillFor);
      rooms.add(Object.values(w.steps).join());
    }
    expect(longestStill * FRAME).toBeLessThan(15); // only ever as long as it keeps facing a corner
    expect(rooms.size).toBeGreaterThan(3); // usually about 13, but some walks go round in circles
  });
});

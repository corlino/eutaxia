import { describe, expect, it } from 'vitest';
import { BOOKS_PER_ROOM } from '../engine/constants.ts';
import { typeOf, type RoomKind } from '../engine/rooms.ts';
import { generator } from '../engine/random.ts';
import { aimAt } from './aim.ts';
import { bookPlace } from './plan.ts';
import { approach, arrivalSpot, departure, direct, DIRECT, glide, NEARBY_SECONDS, follow, remaining } from './route.ts';
import { EYE_HEIGHT, newWalker, type Walker } from './walk.ts';

const kinds: RoomKind[] = [0, 1, 2].flatMap((remainder) => [{ remainder, odd: false }, { remainder, odd: true }]);
const ISOLATED = kinds.filter((k) => typeOf(k) === 'isolated');
const random = (seed: number) => {
  const next = generator([seed, 7, 7, 7]);
  return () => next() / 4294967296;
};
const looking = (w: Walker, target: { x: number; y: number; z: number }) => {
  const eye = { x: w.x, y: EYE_HEIGHT, z: w.z };
  const d = { x: target.x - eye.x, y: target.y - eye.y, z: target.z - eye.z };
  const length = Math.hypot(d.x, d.y, d.z);
  return aimAt(w, eye, { x: d.x / length, y: d.y / length, z: d.z / length });
};

describe('books on shelves', () => {
  it('put shelf 1 at the top, volume 1 on the left, and every shelf within reach', () => {
    expect(bookPlace(0).bottom).toBeGreaterThan(bookPlace(32).bottom);
    expect(bookPlace(0).along).toBeGreaterThan(bookPlace(1).along);
    expect(bookPlace(0).bottom + 0.25).toBeLessThan(2.35);
  });
  it('all 672 can be aimed at from where fast travel stops', () => {
    for (const kind of kinds.slice(0, 2)) for (let slot = 0; slot < BOOKS_PER_ROOM; slot++) {
      const spot = arrivalSpot(kind, slot);
      expect(looking({ ...newWalker(kind), x: spot.x, z: spot.z }, spot.target)).toEqual({ kind: 'book', slot });
    }
  });
  it('the computer can be aimed at, but not from outside the room or on the stairs', () => {
    const isolated = kinds.find((k) => typeOf(k) === 'isolated')!;
    const spot = arrivalSpot(isolated);
    const w = { ...newWalker(isolated), x: spot.x, z: spot.z };
    expect(looking(w, spot.target)).toEqual({ kind: 'computer' });
    expect(looking({ ...w, x: 5.8, z: 0 }, spot.target)).not.toEqual({ kind: 'computer' });
    expect(looking({ ...w, flight: 0 }, spot.target)).toBeNull();
  });
});

/** Follows a whole route at travel speed and fails if anything blocks it. */
function travel(route: Parameters<typeof follow>[0], w: Walker, length: number) {
  let ended = false;
  for (let i = 0; i < (length / 0.5) * 1.05 + 10 && !ended; i++) ended = follow(route, w, 0.5);
  if (!ended) throw new Error(`blocked with ${remaining(route, w).toFixed(1)} m left at ${JSON.stringify(w)}`);
}

describe('fast travel', () => {
  it('sets off by the stairs along a clear path, from any side of the desk', () => {
    for (let seed = 0; seed < 60; seed++) {
      const kind = kinds[seed % 6]!;
      const w = newWalker(kind);
      const angle = seed;
      if (typeOf(kind) === 'isolated') Object.assign(w, { x: Math.cos(angle) * 1.4, z: Math.sin(angle) * 1.4 });
      const route = departure(w, 160, random(seed));
      const length = remaining(route, w);
      expect(length).toBeGreaterThan(150);
      travel(route, w, length);
      expect(w.steps).not.toEqual({ floor: 0, q: 0, r: 0 });
    }
  });
  it('goes straight to nearby places, ending in exactly the right spot', () => {
    const next = random(3);
    const pick = (n: number) => Math.floor(next() * (2 * n + 1)) - n;
    let near = 0;
    for (let i = 0; i < 400; i++) {
      const w = newWalker(ISOLATED[i % 2]!);
      const [x, z] = [Math.cos(i), Math.sin(i)];
      Object.assign(w, { x: x * 1.4, z: z * 1.4, steps: { floor: 3, q: -2, r: 5 } });
      const apart = { floor: pick(3), q: pick(2), r: pick(2) };
      const slot = i % 4 === 0 ? undefined : (i * 97) % BOOKS_PER_ROOM;
      const route = direct(w, apart, slot);
      if (!route) continue;
      near++;
      const length = remaining(route, w);
      expect(length / DIRECT.flat).toBeLessThan(NEARBY_SECONDS);
      travel(route, w, length);
      expect(w.steps).toEqual({ floor: 3 + apart.floor, q: -2 + apart.q, r: 5 + apart.r });
      const spot = arrivalSpot(w.kind, slot);
      expect(Math.hypot(w.x - spot.x, w.z - spot.z)).toBeLessThan(0.05);
      if (slot !== undefined) expect(looking(w, spot.target)).toEqual({ kind: 'book', slot });
    }
    expect(near).toBeGreaterThan(300);
  });
  it('takes only the stairs to another floor of the same room, never turning back', () => {
    for (const kind of ISOLATED) for (let floor = -4; floor <= 4; floor++) {
      const w = newWalker(kind);
      const route = direct(w, { floor, q: 0, r: 0 })!;
      const seen: number[] = [];
      for (let ended = false; !ended;) {
        ended = follow(route, w, 0.2);
        if (seen.at(-1) !== w.steps.floor) seen.push(w.steps.floor);
        expect([w.steps.q, w.steps.r]).toEqual([0, 0]);
      }
      expect(seen).toEqual(Array.from({ length: Math.abs(floor) + 1 }, (_, i) => i * Math.sign(floor) || 0));
    }
  });
  it('gets nearby quickly, without the view ever spinning', () => {
    for (const [i, floor] of [1, -1, 2, -2, 4, -4].entries()) {
      const w = newWalker(ISOLATED[i % 2]!);
      const route = direct(w, { floor, q: 0, r: 0 })!;
      const now = { speed: 0, yaw: Math.PI };
      let seconds = 0;
      for (let ended = false; !ended; seconds += 1 / 60) {
        const next = glide(route, w, now, 1 / 60);
        expect(Math.abs(next.yaw - now.yaw) * 60).toBeLessThan((231 * Math.PI) / 180);
        ({ ended } = next);
        Object.assign(now, next);
      }
      expect(seconds).toBeLessThan(2.5 + Math.abs(floor) * 2.7);
    }
  });
  it('leaves far places to the long journey, and decides quickly', () => {
    const started = performance.now();
    for (const apart of [{ floor: 16, q: 0, r: 0 }, { floor: 0, q: 16, r: -16 }, { floor: 5, q: 6, r: 6 }]) expect(direct(newWalker(ISOLATED[0]!), apart, 5)).toBeNull();
    expect((performance.now() - started) / 3).toBeLessThan(200);
  });
  it('always ends at the exact book, computer or room', () => {
    for (let seed = 0; seed < 300; seed++) {
      const kind = kinds[seed % 6]!;
      const slot = seed % 5 === 0 ? undefined : (seed * 97) % BOOKS_PER_ROOM;
      const { route, start, length } = approach(kind, slot, 110, random(seed));
      const w: Walker = { ...newWalker(start.kind), ...start };
      travel(route, w, length);
      const spot = arrivalSpot(kind, slot);
      expect(w.steps).toEqual({ floor: 0, q: 0, r: 0 });
      expect(w.kind).toEqual(kind);
      expect(Math.hypot(w.x - spot.x, w.z - spot.z)).toBeLessThan(0.05);
      if (slot !== undefined) expect(looking(w, spot.target)).toEqual({ kind: 'book', slot });
    }
  });
});

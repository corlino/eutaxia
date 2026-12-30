import { describe, expect, it } from 'vitest';
import { drawingSchema, LIMITS, SURFACES } from '../../server/shared.ts';
import { generator } from '../engine/random.ts';
import { facingOf, kindAfter, typeOf, type RoomKind } from '../engine/rooms.ts';
import { offset } from './neighbourhood.ts';
import { archTop, at, BALCONY, CASING, CEILING, DOOR_HALF, FRAME_DEPTH, LANTERN, LANDING_STEP, LANDING_TO, legToWall, RISER, SPACING, STAIR_END, STAIR_IN, stepAt, STEPS, STOREY, TREAD, TREAD_THICKNESS, WALL_ANGLES, WALL_IN, WALL_OUT } from './plan.ts';
import { addFarInk, addInk, inParts, noInk, simplify, toUnits } from './strokes.ts';
import { normalOf, onSurface, spotAt } from './surfaces.ts';
import { trace } from './trace.ts';
import { EYE_HEIGHT, groundUnder, newWalker, walk, type Walker } from './walk.ts';

const kinds: RoomKind[] = [0, 1, 2].flatMap((remainder) => [{ remainder, odd: false }, { remainder, odd: true }]);
const PLUS: RoomKind = { remainder: 1, odd: false };
const ISOLATED: RoomKind = { remainder: 0, odd: false };
/** Looks from a place given in the room's own directions toward another. */
function see(kind: RoomKind, from: readonly [number, number], to: readonly [number, number, number], eye = EYE_HEIGHT) {
  const s = facingOf(kind) === '+' ? 1 : -1;
  const w: Walker = { ...newWalker(kind), x: from[0] * s, z: from[1] * s };
  const d = [to[0] * s - w.x, to[1] - eye, to[2] * s - w.z] as const;
  const l = Math.hypot(...d);
  return spotAt(w, { x: w.x, y: eye, z: w.z }, { x: d[0] / l, y: d[1] / l, z: d[2] / l });
}
const flat = (p: readonly [number, number], y: number) => [p[0], y, p[1]] as const;

describe('surfaces for drawing', () => {
  it('are walls, floors, ceilings, balconies and desks', () => {
    expect(see(PLUS, at(0, 2.5, 1.8), flat(at(0, WALL_IN, 1.8), 1.5))).toMatchObject({ surface: 'wall-0', v: 1.5 });
    expect(see(PLUS, [0, 0], [0.5, 0, 0.5])).toMatchObject({ surface: 'floor', u: 0.5, v: 0.5 });
    expect(see(PLUS, [1.6, 0], [2, 4.2, 0.5])?.surface).toBe('ceiling');
    expect(see(PLUS, at(60, 5.8, 0), flat(at(60, 5.9, 1), 0))?.surface).toBe('floor');
    expect(see(PLUS, at(60, 5.8, 0), flat(at(60, 5.9, 1), 4.2))?.surface).toBe('ceiling');
    expect(see(ISOLATED, [0, 1], [0.6, 0.75, 0.2])?.surface).toBe('desk');
  });
  it('include every side of a desk, seen from the right side only', () => {
    const looks: [string, [number, number], [number, number, number]][] = [
      ['desk-leg-front', [0.75, 1.4], [0.75, 0.3, 0.37]], ['desk-front', [0.4, 1.4], [0.4, 0.72, 0.4]],
      ['desk-leg-back', [0.75, -1.4], [0.75, 0.3, -0.37]], ['desk-back', [0.4, -1.4], [0.4, 0.72, -0.4]],
      ['desk-right', [1.7, 0.2], [0.8, 0.4, 0.1]], ['desk-left', [-1.7, 0.2], [-0.8, 0.4, 0.1]],
      ['desk-inner-right', [-0.6, 1.4], [0.7, 0.2, 0.1]], ['desk-inner-left', [0.6, 1.4], [-0.7, 0.2, 0.1]],
    ];
    for (const [surface, from, to] of looks) {
      const spot = see(ISOLATED, from, to);
      expect(spot?.surface).toBe(surface);
      onSurface(spot!.surface, spot!.u, spot!.v).forEach((n, k) => expect(Math.abs(n - to[k]!)).toBeLessThan(0.006));
    }
    // From up close, the top of the desk is in the way of the panels under it.
    expect(see(ISOLATED, [0, 0.7], [0.7, 0.6, -0.2])?.surface).toBe('desk');
    expect(see(PLUS, [0.75, 1.4], [0.75, 0.3, 0.37])?.surface).toBe('floor');
  });
  it('include the bare stone outside and the front of the arches, but not bookcases or columns', () => {
    const outside = (angle: number, along: number, y: number) => see(PLUS, at(angle, 6, along), flat(at(angle, WALL_OUT, along), y))?.surface;
    expect(outside(0, 1.8, 1.5)).toBe('outer-0');
    expect(outside(60, 1.8, 1.5)).toBe('outer-1');
    expect(outside(60, 0, 2.8)).toBe('outer-1'); // above a bookcase
    expect(outside(0, 0, 2.8)).toBe('outer-0'); // above a doorway
    for (const y of [0.3, 1.5, 2.2]) expect(outside(60, 1.2, y)).toBeUndefined();
    // The arch stands out from the wall, and its front is the same stone.
    const front = (angle: number, along: number, y: number) => see(PLUS, at(angle, 6, along), flat(at(angle, WALL_OUT + FRAME_DEPTH, along), y))?.surface;
    expect(front(0, 1.45, 1.5)).toBe('frame-0');
    expect(front(60, -1.45, 1.5)).toBe('frame-1');
    for (const angle of [0, 60]) expect(front(angle, 0.3, archTop(0.3) - 0.05)).toBe(`frame-${angle / 60}`);
    // And the bare stone just above it.
    for (const angle of [0, 60]) expect(see(PLUS, at(angle, WALL_OUT + 0.9, 0.7), flat(at(angle, WALL_OUT, 0.7), 3.79))?.surface).toBe(`outer-${angle / 60}`);
    // Right up to the timber round a doorway: above it, and beside it. Not the timber itself.
    expect(outside(0, 0, 2.42)).toBe('outer-0');
    expect(outside(0, 1.31, 1.2)).toBe('outer-0');
    expect(outside(0, 0, 2.27)).toBeUndefined();
    expect(outside(0, 1.17, 1.2)).toBeUndefined();
    // The board along the top of a bookcase.
    expect(outside(60, 0, 2.38)).toBeUndefined();
    expect(outside(60, 0, 3.6)).toBeUndefined();
    expect(outside(60, 2.5, 1.5)).toBeUndefined();
    expect(outside(0, 0, 3.1)).toBeUndefined(); // the star
    expect(outside(60, 1.7, 4)).toBeUndefined(); // the bands and brackets
  });
  it('run right up to the beams of a bracket, on the wall and overhead, but not through them', () => {
    const eye = at(60, 5.5, 1);
    const wall = (along: number, y: number) => see(PLUS, eye, flat(at(60, WALL_OUT, along), y))?.surface;
    const above = (out: number, along: number, from = eye) => see(PLUS, from, flat(at(60, WALL_OUT + out, along), CEILING))?.surface;
    expect(wall(1.5, 3.75)).toBe('outer-1');
    expect(wall(1.86, 3.6)).toBeUndefined(); // the lowest beam
    // Beside the bracket, where a whole box used to be blocked.
    for (const out of [0.2, 0.4, 0.6]) expect(above(out, 1.4, at(60, 5.2, 1.2))).toBe('ceiling');
    // From straight below, the stone between two crossbeams shows, and the beams hide what is above them.
    expect(above(0.63, 0.25, at(60, WALL_OUT + 0.63, 0.25))).toBe('ceiling');
    expect(above(0.78, 0.25, at(60, WALL_OUT + 0.78, 0.25))).toBeUndefined();
    expect(above(0.63, 0, at(60, WALL_OUT + 0.63, 0))).toBeUndefined();
  });
  it('are not lanterns, or what stands right behind them', () => {
    const lamp = at(60, LANTERN.out, LANTERN.along);
    expect(see(PLUS, at(60, 6, LANTERN.along), flat(lamp, 2.5))).toBeNull();
    expect(see(PLUS, [0, 1.6], [0, 2.9, 0])).toBeNull();
  });
  it('a stroke round a corner reaches the edge on both sides, and one past a doorway leaves a gap', () => {
    const w = { ...newWalker(PLUS), x: 0, z: 0 };
    const line = (a: readonly [number, number], b: readonly [number, number], y: number) => {
      // Treats metres along the straight line from a to b as pixels.
      const pick = (x: number) => {
        const t = x / 400;
        const d = [a[0] + (b[0] - a[0]) * t, y - EYE_HEIGHT, a[1] + (b[1] - a[1]) * t] as const;
        const l = Math.hypot(...d);
        return spotAt(w, { x: 0, y: EYE_HEIGHT, z: 0 }, { x: d[0] / l, y: d[1] / l, z: d[2] / l }, true);
      };
      const pieces: { surface: string; u: number }[][] = [[]];
      const first = { x: 0, y: 0, spot: pick(0) };
      if (first.spot) pieces.at(-1)!.push(first.spot);
      trace(first, { x: 400, y: 0, spot: pick(400) }, pick, (spot) => pieces.at(-1)!.push(spot), () => pieces.push([]));
      return pieces.filter((piece) => piece.length);
    };
    const corner = line(at(0, WALL_IN, 1.8), at(60, WALL_IN, -1.8), 0.9);
    const onWalls = corner.filter((piece) => piece[0]!.surface.startsWith('wall'));
    expect(onWalls.map((piece) => piece[0]!.surface)).toEqual(['wall-0', 'wall-1']);
    expect(onWalls[0]!.at(-1)!.u).toBeCloseTo(2.4, 1);
    expect(onWalls[1]![0]!.u).toBeCloseTo(-2.4, 1);
    const door = line(at(0, WALL_IN, -1.6), at(0, WALL_IN, 1.6), 1.6).filter((piece) => piece[0]!.surface === 'wall-0');
    expect(door).toHaveLength(2);
    expect(door[0]!.at(-1)!.u).toBeCloseTo(-DOOR_HALF - CASING.width, 1);
    expect(door[1]![0]!.u).toBeCloseTo(DOOR_HALF + CASING.width, 1);
  });
  it('are not bookcases, outer frames, stairwells, stairs, the computer, or anything through a wall or out of reach', () => {
    expect(see(PLUS, at(60, 5.6, 0), flat(at(60, WALL_OUT, 0), 1.5))).toBeNull();
    expect(see(PLUS, at(60, 2.7, 0), flat(at(60, (STAIR_IN + WALL_IN) / 2, 1), 0))).toBeNull();
    expect(see(ISOLATED, [0, 1], [0, 0.9, 0])).toBeNull();
    expect(see(PLUS, at(60, 2.7, 0), flat(at(60, 5.2, 0), 0))).toBeNull();
    expect(see(PLUS, [0, 0], flat(at(0, WALL_IN, 1.8), 1.5))).toBeNull();
  });
  it('carry on up the wall beside the stairs, over the edge of the floor above', () => {
    for (const kind of [PLUS, { remainder: 1, odd: true }, ISOLATED]) for (const flight of [0, 1, 2]) {
      const angle = WALL_ANGLES[flight]! + 60;
      const s = facingOf(kind) === '+' ? 1 : -1;
      let lines = 0;
      for (let step = LANDING_STEP + 1; step < STEPS; step++) {
        const position = LANDING_TO + (step - LANDING_STEP - 0.5) * TREAD;
        const from = at(angle, STAIR_IN + 0.4, legToWall(position));
        const eye = { x: from[0] * s, y: step * RISER + EYE_HEIGHT, z: from[1] * s };
        // Down the wall on either side of the floor's edge, a centimetre at a time. Not at the well's own ends, or behind the steps.
        for (const ahead of [0, 0.5, 1]) {
          if (position + ahead > STAIR_END - 0.05) continue;
          const seen = new Set<string>();
          // The next flight up climbs the same wall, and hides what is above its steps.
          const [ax, az] = at(angle, WALL_IN - 0.01, legToWall(position + ahead));
          const above = stepAt(WALL_ANGLES.indexOf(((angle + 180) % 360) as 60), -ax, -az) * RISER - TREAD_THICKNESS;
          for (let y = STOREY + Math.min(0.4, above - 0.05); y > CEILING - 0.3; y -= 0.01) {
            const [x, z] = at(angle, WALL_IN, legToWall(position + ahead));
            const low = stepAt(flight, ...at(angle, WALL_IN - 0.01, legToWall(position + ahead))) * RISER;
            if (y < low + 0.05) break;
            if (Math.abs(y - CEILING) < 0.001) continue; // either room will do, exactly on the line
            const d = [x * s - eye.x, y - eye.y, z * s - eye.z] as const;
            const l = Math.hypot(...d);
            if (l > 4.9) continue;
            const spot = spotAt({ ...newWalker(kind), x: eye.x, z: eye.z }, eye, { x: d[0] / l, y: d[1] / l, z: d[2] / l }, true);
            if (!spot) throw new Error(`nothing at height ${y} from step ${step} of flight ${flight}`);
            const upstairs = y > CEILING + 1e-9;
            expect(spot.room).toEqual({ floor: upstairs ? 1 : 0, q: 0, r: 0 });
            // The edge of the floor is part of the wall above it, so one line covers both.
            expect(spot.v).toBeCloseTo(upstairs ? y - STOREY : y, 6);
            const [px, , pz] = onSurface(spot.surface, spot.u, spot.v);
            const turn = upstairs ? -s : s;
            expect(Math.hypot(px * turn - x * s, pz * turn - z * s)).toBeLessThan(0.006);
            seen.add(spot.surface);
          }
          if (seen.size === 2) lines++;
        }
      }
      expect(lines).toBeGreaterThan(5);
    }
    // From the floor, the steps hide the wall down the well. Elsewhere the floor itself does.
    const down = (angle: number, along: number, y: number) => see(PLUS, at(angle, STAIR_IN - 0.1, along), flat(at(angle, WALL_IN, along), y));
    for (const y of [-0.15, -0.6]) expect(down(60, 0, y)).toBeNull();
    expect(down(0, 1.6, -0.15)?.surface).toBe('floor');
  });
  it('a bridge is the same place from both ends', () => {
    for (const kind of kinds.filter((k) => typeOf(k) === 'bridged')) for (const [door, angle] of [0, 240, 120].entries()) {
      const mine = see(kind, at(angle, SPACING / 2 - 0.2, 0), flat(at(angle, SPACING / 2 + 0.8, 0.5), 0))!;
      const s = facingOf(kind) === '+' ? 1 : -1;
      expect(mine.surface).toBe(`bridge-${door}`);
      expect(facingOf(kindAfter(kind, 0, mine.room.q, mine.room.r))).toBe('+');
      const centre = offset(0, mine.room.q, mine.room.r);
      const [x, , z] = onSurface(mine.surface, mine.u, mine.v);
      const [wx, wz] = at(angle, SPACING / 2 + 0.8, 0.5);
      expect([centre.x + x, centre.z + z].map((n) => n.toFixed(6))).toEqual([wx * s, wz * s].map((n) => n.toFixed(6)));
    }
  });
  it('marks land exactly where a wandering player points, facing them', () => {
    const next = generator([5, 5, 5, 5]);
    const r = () => next() / 4294967296;
    const seen = new Set<string>();
    for (const kind of kinds) {
      const w = newWalker(kind);
      let heading = 0;
      for (let i = 0; i < 6000; i++) {
        if (i % 60 === 0) heading = r() * 7;
        walk(w, Math.cos(heading) * 0.06, Math.sin(heading) * 0.06, 1 / 60);
        const eye = { x: w.x, y: groundUnder(w) + EYE_HEIGHT, z: w.z };
        const turn = r() * 7;
        const tilt = (r() - 0.5) * 3;
        const look = { x: Math.cos(turn) * Math.cos(tilt), y: Math.sin(tilt), z: Math.sin(turn) * Math.cos(tilt) };
        const spot = spotAt(w, eye, look);
        if (!spot) continue;
        seen.add(spot.surface);
        const there = kindAfter(w.kind, spot.room.floor, spot.room.q, spot.room.r);
        const s = facingOf(there) === '+' ? 1 : -1;
        const c = offset(spot.room.floor, spot.room.q, spot.room.r);
        const [x, y, z] = onSurface(spot.surface, spot.u, spot.v);
        const to = [c.x + x * s - eye.x, c.y + y - eye.y, c.z + z * s - eye.z] as const;
        const distance = Math.hypot(...to);
        const off = Math.hypot(to[0] / distance - look.x, to[1] / distance - look.y, to[2] / distance - look.z);
        // Marks float 4 mm off the surface, so very slanting views may differ by that much.
        if (off * distance > 0.006) throw new Error(`${spot.surface} is off by ${off * distance}: ${JSON.stringify({ w, look, spot })}`);
        const n = normalOf(spot.surface);
        expect(n[0] * s * look.x + n[1] * look.y + n[2] * s * look.z).toBeLessThan(0);
      }
    }
    // The sides of a desk are small enough to be missed by chance, and are checked above.
    expect([...seen].filter((name) => !name.startsWith('desk-')).sort()).toEqual(['bridge-0', 'bridge-1', 'bridge-2', 'ceiling', 'desk', 'floor', 'frame-0', 'frame-1', 'frame-2', 'frame-3', 'frame-4', 'frame-5', 'outer-0', 'outer-1', 'outer-2', 'outer-3', 'outer-4', 'outer-5', 'wall-0', 'wall-1', 'wall-2', 'wall-3', 'wall-4', 'wall-5']);
    // The far end of a bridge is the furthest place anyone can draw.
    expect(toUnits(SPACING - BALCONY)).toBeLessThan(LIMITS.furthest);
  });
});

describe('strokes', () => {
  it('keep their shape with far fewer points', () => {
    const line = Array.from({ length: 200 }, (_, i) => [i, 7]).flat();
    expect(simplify(line).stroke).toEqual([0, 7, 199, 7]);
    const circle = Array.from({ length: 400 }, (_, i) => [Math.round(Math.cos(i / 63) * 100), Math.round(Math.sin(i / 63) * 100)]).flat();
    const less = simplify(circle).stroke;
    expect(less.length).toBeLessThan(circle.length / 4);
    expect(simplify([3, 4])).toEqual({ stroke: [3, 4] });
    // A straight line that swells in the middle keeps the point that shows it.
    expect(simplify([0, 0, 50, 0, 100, 0, 150, 0, 200, 0], [30, 45, 60, 45, 30])).toEqual({ stroke: [0, 0, 100, 0, 200, 0], widths: [30, 60, 30] });
  });
  it('without widths look exactly as they did before lines had any', () => {
    const [plain, usual] = [noInk(), noInk()];
    addInk(plain, 'wall-1', { strokes: [[0, 500, 40, 560]] });
    addInk(usual, 'wall-1', { strokes: [[0, 500, 40, 560]], widths: [[55, 55]] });
    plain.positions.forEach((n, i) => expect(usual.positions[i]).toBeCloseTo(n, 9));
  });
  it('are simpler and no thinner than asked from afar, and dots are kept', () => {
    const circle = Array.from({ length: 121 }, (_, i) => [Math.round(Math.cos(i / 19.1) * 150), 700 + Math.round(Math.sin(i / 19.1) * 150)]).flat();
    const [near, far, dot] = [noInk(), noInk(), noInk()];
    addInk(near, 'outer-1', { strokes: [circle] });
    addFarInk(far, 'outer-1', { strokes: [circle] }, false, 0.024);
    expect(far.positions.length).toBeLessThan(near.positions.length / 5);
    addFarInk(dot, 'outer-1', { strokes: [[0, 700]] }, false, 0.024);
    const heights = dot.positions.filter((_, i) => i % 3 === 1);
    expect(Math.max(...heights) - Math.min(...heights)).toBeCloseTo(0.024 * Math.sin(Math.PI / 3), 4);
  });
  it('keep their width round gentle bends, using about two corners for each point', () => {
    const wave = Array.from({ length: 200 }, (_, i) => [i * 8 - 800, 700 + Math.round(Math.sin(i / 6) * 40)]).flat();
    const ink = noInk();
    addInk(ink, 'wall-1', { strokes: [wave] });
    const count = ink.positions.length / 3;
    expect(count).toBeLessThan(200 * 2 + 20);
    // Corners come in pairs after the round start, half a line to each side.
    for (let i = 6; i + 1 < count - 6; i += 2) {
      const [a, b] = [ink.positions.slice(i * 3, i * 3 + 3), ink.positions.slice(i * 3 + 3, i * 3 + 6)];
      const across = Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
      expect(across).toBeGreaterThan(0.0109);
      expect(across).toBeLessThan(0.0118);
    }
  });
  it('split into parts the API accepts, losing nothing', () => {
    const long = Array.from({ length: 6001 }, (_, i) => [i % 2000, 1]).flat();
    const many = Array.from({ length: 450 }, () => [1, 2, 3, 4]);
    const parts = inParts({ strokes: [long, ...many, [9, 9]] });
    for (const part of parts) expect(drawingSchema.safeParse({ room: '0'.repeat(64), surface: 'floor', ...part }).success).toBe(true);
    const all = parts.flatMap(({ strokes }) => strokes);
    expect(all.at(-1)).toEqual([9, 9]);
    expect(all.filter((s) => s.length === 4)).toHaveLength(450);
    // Pieces of the long stroke overlap by one point so there is no gap.
    expect(all[1]!.slice(0, 2)).toEqual(all[0]!.slice(-2));
    // Each point keeps its own width, wherever the cuts fall.
    const widths = long.filter((_, i) => i % 2 === 0).map((u) => 10 + (u % 90));
    const wide = inParts({ strokes: [long], widths: [widths] });
    for (const part of wide) {
      expect(drawingSchema.safeParse({ room: '0'.repeat(64), surface: 'floor', ...part }).success).toBe(true);
      part.strokes.forEach((stroke, i) => expect(part.widths![i]).toEqual(stroke.filter((_, k) => k % 2 === 0).map((u) => 10 + (u % 90))));
    }
    const ink = noInk();
    addInk(ink, 'wall-2', { strokes: [[0, 0, 100, 100]] });
    expect(ink.positions.length).toBe(ink.normals.length);
    expect(ink.index.length / 3).toBe(4 * 2 + 2);
  });
  it('face the player on every surface, so they catch the light', () => {
    for (const surface of SURFACES) {
      const ink = noInk();
      addInk(ink, surface, { strokes: [[0, 500, 40, 560, 90, 480]], widths: [[20, 80, 30]] });
      const { positions, normals: n, index } = ink;
      for (let t = 0; t < index.length; t += 3) {
        const p = [0, 1, 2].flatMap((c) => positions.slice(index[t + c]! * 3, index[t + c]! * 3 + 3));
        const i = index[t]! * 3;
        const [a, b, c, d, e, f] = [3, 4, 5, 6, 7, 8].map((k) => p[k]! - p[k % 3]!) as [number, number, number, number, number, number];
        expect((b * f - c * e) * n[i]! + (c * d - a * f) * n[i + 1]! + (a * e - b * d) * n[i + 2]!).toBeGreaterThan(0);
      }
    }
  });
});

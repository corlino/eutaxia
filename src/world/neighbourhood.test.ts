import { expect, it } from 'vitest';
import { DOORWAYS, facingOf, kindAfter, typeOf } from '../engine/rooms.ts';
import { at, DOOR_ANGLES, SPACING } from './plan.ts';
import { neighbourhood, offset } from './neighbourhood.ts';

it('draws the next room exactly where a bridge delivers the player', () => {
  DOORWAYS.forEach(([q, r], door) => {
    const [x, z] = at(DOOR_ANGLES[door]!, SPACING, 0);
    const drawn = offset(0, q, r);
    expect(drawn.x).toBeCloseTo(x, 9);
    expect(drawn.z).toBeCloseTo(z, 9);
  });
});

it('a third of visible rooms are isolated, and rooms agree with the rules whichever room you stand in', () => {
  for (const remainder of [0, 1, 2]) for (const odd of [false, true]) {
    const kind = { remainder, odd };
    const rooms = neighbourhood(kind);
    expect(rooms.length).toBeLessThan(1500); // the most Library.tsx can draw
    expect(rooms.filter((room) => room.isolated).length / rooms.length).toBeCloseTo(1 / 3, 1);
    const above = rooms.find((room) => room.x === 0 && room.z === 0 && room.y > 0 && room.y < 5)!;
    const next = kindAfter(kind, 1, 0, 0);
    expect(above).toMatchObject({ isolated: typeOf(next) === 'isolated', sign: facingOf(next) === '+' ? 1 : -1 });
  }
});

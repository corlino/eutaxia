import { facingOf, kindAfter, typeOf, type RoomKind } from '../engine/rooms.ts';
import { SPACING, STOREY } from './plan.ts';

/** Nothing is visible past this distance, in metres. */
export const VIEW = 70;
/** Rooms nearer than this are drawn with full detail and real books. */
export const DETAIL = 24;
/** Rooms nearer than this keep their railings, brackets and stars. */
export const MIDDLE = 45;
/** Share of those distances in use. A slow computer lowers it. */
export const reach = { detail: 1 };

export interface NearbyRoom {
  floor: number;
  q: number;
  r: number;
  x: number;
  y: number;
  z: number;
  /** 1 for "+" rooms, -1 for those turned 180 degrees. */
  sign: 1 | -1;
  isolated: boolean;
}

/** Centre of a room relative to one `q`, `r` and `floor` away. */
export const offset = (floor: number, q: number, r: number) => ({
  x: SPACING * (q + r / 2),
  y: STOREY * floor,
  z: (SPACING * r * Math.sqrt(3)) / 2,
});

const REACH = VIEW + SPACING / 2;
const cache = new Map<string, NearbyRoom[]>();

/** Every room that could be seen from here. There are only six cases, so each is worked out once. */
export function neighbourhood(kind: RoomKind): NearbyRoom[] {
  const id = `${kind.remainder}${kind.odd}`;
  const known = cache.get(id);
  if (known) return known;
  const rooms: NearbyRoom[] = [];
  const floors = Math.ceil(REACH / STOREY);
  const across = Math.ceil(REACH / (SPACING * 0.86));
  for (let floor = -floors; floor <= floors; floor++) for (let q = -across; q <= across; q++) for (let r = -across; r <= across; r++) {
    const place = offset(floor, q, r);
    if (Math.hypot(place.x, place.y, place.z) > REACH) continue;
    const there = kindAfter(kind, floor, q, r);
    rooms.push({ floor, q, r, ...place, sign: facingOf(there) === '+' ? 1 : -1, isolated: typeOf(there) === 'isolated' });
  }
  cache.set(id, rooms);
  return rooms;
}

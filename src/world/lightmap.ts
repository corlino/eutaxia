import type { Surface } from '../../server/shared.ts';
import {
  against, ARCH, BALCONY, BOOK, CEILING, DESK, DOOR_ANGLES, DOOR_HALF, SLAB, SPACING, WALL_IN, WALL_OUT,
} from './plan.ts';

/**
 * Every room is lit the same way, so its light is worked out once by `light/bake.ts` and saved.
 * Big flat surfaces share one picture, laid out here. Everything else keeps its light at its corners.
 */
export const ATLAS = 1024;
/** Brightest light that can be saved. Values are stored as square roots to keep the shadows smooth. */
export const BRIGHTEST = 4;

type Vec = readonly [number, number, number];
interface Tile {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Metres covered, across and down. */
  u: readonly [number, number];
  v: readonly [number, number];
}
const FLOOR = [-7.6, 7.6] as const;
const TALL = [0, CEILING] as const;
const INNER = [-2.42, 2.42] as const;
const OUTER = [-2.72, 2.72] as const;
export const TILES = {
  bridged: { x: 0, y: 0, w: 512, h: 512, u: FLOOR, v: FLOOR },
  isolated: { x: 512, y: 0, w: 512, h: 512, u: FLOOR, v: FLOOR },
  ceiling: { x: 0, y: 512, w: 512, h: 512, u: FLOOR, v: FLOOR },
  innerDoor: { x: 512, y: 512, w: 256, h: 224, u: INNER, v: TALL },
  innerFull: { x: 768, y: 512, w: 256, h: 224, u: INNER, v: TALL },
  outerDoor: { x: 512, y: 736, w: 256, h: 224, u: OUTER, v: TALL },
  outerFull: { x: 768, y: 736, w: 256, h: 224, u: OUTER, v: TALL },
  bridge: { x: 512, y: 960, w: 384, h: 64, u: [BALCONY - 0.1, SPACING - BALCONY + 0.1], v: [-DOOR_HALF - 0.12, DOOR_HALF + 0.12] },
  desk: { x: 896, y: 960, w: 128, h: 64, u: [-DESK.halfWidth, DESK.halfWidth], v: [-DESK.halfDepth, DESK.halfDepth] },
} as const satisfies Record<string, Tile>;
export type TileName = keyof typeof TILES;

const within = (value: number, [low, high]: readonly [number, number]) => Math.min(1, Math.max(0, (value - low) / (high - low)));

/** Where a place on a surface is in the picture, from 0 to 1. Half a dot is kept clear so tiles never mix. */
export function inAtlas(name: TileName, u: number, v: number): [number, number] {
  const t = TILES[name];
  return [(t.x + 0.5 + within(u, t.u) * (t.w - 1)) / ATLAS, (t.y + 0.5 + within(v, t.v) * (t.h - 1)) / ATLAS];
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;

/** The tile that lights a flat face, or null if its light is kept at its corners. */
export function tileFor(normal: Vec, corners: readonly Vec[], isolated: boolean): ((p: Vec) => [number, number]) | null {
  const [first] = corners as [Vec];
  if (!corners.every((p) => near((p[0] - first[0]) * normal[0] + (p[1] - first[1]) * normal[1] + (p[2] - first[2]) * normal[2], 0))) return null;
  if (Math.abs(normal[1]) > 0.99) {
    if (normal[1] > 0 && near(first[1], 0)) {
      for (const angle of DOOR_ANGLES) {
        if (corners.every((p) => against(angle, p[0], p[2]).out > BALCONY - 1e-4 && Math.abs(against(angle, p[0], p[2]).along) < DOOR_HALF + 0.11)) {
          return (p) => {
            const { out, along } = against(angle, p[0], p[2]);
            return inAtlas('bridge', out, along);
          };
        }
      }
      if (corners.every((p) => Math.hypot(p[0], p[2]) < 7.6)) return (p) => inAtlas(isolated ? 'isolated' : 'bridged', p[0], p[2]);
    }
    // The underside of a floor is the ceiling of the room below, which is turned around.
    if (normal[1] < 0 && near(first[1], -SLAB) && corners.every((p) => Math.hypot(p[0], p[2]) < 7.6)) return (p) => inAtlas('ceiling', -p[0], -p[2]);
    if (normal[1] > 0 && near(first[1], DESK.height) && corners.every((p) => Math.abs(p[0]) <= DESK.halfWidth + 1e-4)) return (p) => inAtlas('desk', p[0], p[2]);
    return null;
  }
  if (Math.abs(normal[1]) > 0.01) return null;
  for (let index = 0; index < 6; index++) {
    const angle = index * 60;
    const facing = against(angle, normal[0], normal[2]).out;
    const { out } = against(angle, first[0], first[2]);
    if (facing < -0.999 && near(out, WALL_IN)) return (p) => inAtlas(index % 2 ? 'innerFull' : 'innerDoor', against(angle, p[0], p[2]).along, p[1]);
    if (facing > 0.999 && (near(out, WALL_OUT) || near(out, BOOK.face))) return (p) => inAtlas(index % 2 ? 'outerFull' : 'outerDoor', against(angle, p[0], p[2]).along, p[1]);
  }
  return null;
}

/** The light on a drawing, by the names drawings are saved under. The sides of a desk are not in the picture. */
export function lightOn(surface: Surface, u: number, v: number, isolated: boolean): [number, number] {
  if (surface === 'floor') return inAtlas(isolated ? 'isolated' : 'bridged', u, v);
  if (surface === 'ceiling') return inAtlas('ceiling', u, v);
  if (surface === 'desk') return inAtlas('desk', u, v);
  if (surface.startsWith('desk')) return [-1, -1];
  if (surface.startsWith('bridge')) return inAtlas('bridge', u, v);
  const full = Number(surface.slice(-1)) % 2 === 1;
  return surface.startsWith('wall') ? inAtlas(full ? 'innerFull' : 'innerDoor', u, v) : inAtlas(full ? 'outerFull' : 'outerDoor', u, v);
}

/** Light for the front of a book, which stands a little behind the face of the wall. */
export const lightOnShelf = (along: number, y: number) => inAtlas('outerFull', along, Math.min(y, ARCH.spring));

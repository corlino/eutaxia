import { SHELVES, VOLUMES } from '../engine/constants.ts';
import { fromSlot } from '../engine/rooms.ts';

/**
 * The shape of one room, in metres. Both the picture and the collisions are built from this file.
 *
 * Coordinates are x and z on the floor, y up. Angles grow clockwise seen from above. A room is
 * described facing "+", with doorways at 0, 120 and 240 degrees; a "-" room is the same thing
 * turned 180 degrees, so its points are simply negated.
 */
export type Point = readonly [x: number, z: number];

const TAN30 = Math.tan(Math.PI / 6);

export const STOREY = 4.5;
export const SPACING = 21;
export const SLAB = 0.3;
export const CEILING = STOREY - SLAB;

const INNER_SIDE = 4.8;
/** Distances from the centre of the room to each line, measured square to a wall. */
export const WALL_IN = INNER_SIDE / 2 / TAN30;
export const WALL_OUT = WALL_IN + 0.5;
export const BALCONY = WALL_OUT + 1.8;

export const DOOR_HALF = 1.1;
export const DOOR_HEIGHT = 2.2;
export const GATEWAY_HALF = 1.5;
export const GATEWAY_HEIGHT = 3.7;
/** How far the carved frames stand out from the outer walls. */
export const FRAME_DEPTH = 0.12;
/** The arch over every doorway and bookcase springs from this height. */
export const ARCH = { spring: 2.42, ring: 0.1 };
/** Top of the arch at a place along the wall, `inset` metres in from its outer edge. */
export function archTop(along: number, inset = 0): number {
  const t = Math.min(1, Math.abs(along) / (GATEWAY_HALF - inset));
  return ARCH.spring + (GATEWAY_HEIGHT - ARCH.spring - inset) * (0.86 * Math.sqrt(1 - t * t) + 0.14 * (1 - t));
}
/** The jade star in the middle of each arch. */
export const STAR = { y: 3.08, radius: 0.24 };
/** Timber around the inside of each doorway. */
export const CASING = { width: 0.13, top: 0.11, depth: 0.04, lap: 0.08 };
/** Bands at the top of the outer walls, jade and then limestone, and round the edge of the ceiling inside. */
export const CORNICE = 3.92;
export const BANDS = { split: CORNICE + 0.1, jade: 0.045, limestone: 0.08 };
export const CEILING_BEAM = { low: 3.94, depth: 0.14 };
export const RAIL_HEIGHT = 1.15;
export const COLUMN_RADIUS = 0.55;
export const COLUMN_DISTANCE = WALL_OUT / Math.cos(Math.PI / 6);
/** The drums a column is made of, as radius, bottom and top. Anything wider than 0.575 would come through the corner of the room inside. */
export const COLUMN = [[0.57, 0, 0.14], [0.535, 0.14, 0.28], [0.47, 0.28, 3.16], [0.545, 3.16, 3.27], [0.52, 3.27, 3.39], [0.56, 3.39, 3.51], [0.47, 3.51, CEILING]] as const;
export const DESK = { halfWidth: 0.8, halfDepth: 0.4, height: 0.75, top: 0.06, leg: 0.1, inset: 0.03 };

/** Stairs hug the inside of a full wall, turn one corner and cross above a doorway. */
export const STAIR_WIDTH = 1.1;
export const STAIR_IN = WALL_IN - STAIR_WIDTH;
export const STEPS = 25;
export const RISER = STOREY / STEPS;
export const TREAD = 0.3;
export const TREAD_THICKNESS = 0.2;
export const LEG_ONE_STEPS = 11;
export const LANDING_STEP = LEG_ONE_STEPS + 1;
/** Length of one leg along its centre line, corner to corner. */
export const LEG = (WALL_IN - STAIR_WIDTH / 2) * 2 * TAN30;
const LANDING_HALF = 0.5;
/** Positions along a leg, from its anticlockwise corner. */
export const STAIR_START = LEG - LANDING_HALF - LEG_ONE_STEPS * TREAD;
export const LANDING_FROM = LEG - LANDING_HALF;
export const LANDING_TO = LANDING_HALF;
export const STAIR_END = LANDING_HALF + (STEPS - LANDING_STEP - 1) * TREAD;

/** Bookcases are set into the outer face of each full wall. */
export const CASE = { half: 1.3, depth: 0.24, bottom: 0.1, pitch: 0.31, board: 0.03, get top() { return this.bottom + SHELVES * this.pitch + this.board; } };
export const BOOK = { width: (CASE.half * 2) / VOLUMES, height: 0.25, depth: 0.19, face: WALL_OUT - 0.015 };

/**
 * Where a book stands. Facing a bookcase, shelf 1 is at the top and volume 1 on the left.
 * Part of the world freeze: moving books would send saved locations to the wrong one.
 */
export function bookPlace(slot: number) {
  const { wall, shelf, volume } = fromSlot(slot);
  return {
    angle: WALL_ANGLES[wall - 1]!,
    along: CASE.half - (volume - 0.5) * BOOK.width,
    bottom: CASE.bottom + (SHELVES - shelf) * CASE.pitch + CASE.board,
  };
}

/** Two amber lanterns hang outside each wall, at these distances either side of its middle. */
export const LANTERN = { out: WALL_OUT + 0.42, along: 1.86, low: 2.22, high: 2.74, radius: 0.17 };
/** The room lantern: nested cane drums from the lowest up, as radius, bottom and top. */
export const DRUMS = [[0.36, 2.2, 2.5], [0.6, 2.4, 2.78], [0.95, 2.7, 3.2], [0.72, 3.14, 3.44], [0.52, 3.4, 3.66], [0.33, 3.62, 3.84]] as const;
export const CORE = { radius: 0.2, low: 2.24, high: 3.78 };
/** Stacked timber under each balcony: how far along the wall they stand, and how low they reach. */
export const BRACKETS = { along: [-LANTERN.along, 0, LANTERN.along], low: 3.54 };
/** The beams of one bracket, each from one place (out, along) to another, with the height of its middle and its thickness. */
export function bracketBeams(from: number, along: number) {
  const beams: { a: Point; b: Point; y: number; size: number }[] = [];
  for (let tier = 0; tier < 3; tier++) {
    const y = BRACKETS.low + 0.06 + tier * 0.2;
    const out = from + 0.2 + tier * 0.29;
    const half = 0.26 + tier * 0.11;
    beams.push({ a: [from, along], b: [out + 0.09, along], y, size: 0.11 }, { a: [out, along - half], b: [out, along + half], y: y + 0.06, size: 0.09 });
    for (const side of [-1, 1]) beams.push({ a: [out - 0.065, along + side * (half - 0.05)], b: [out + 0.065, along + side * (half - 0.05)], y: y + 0.13, size: 0.09 });
  }
  return beams;
}

/** The computer stands in the middle of the desk, with its screen facing 90 degrees. */
export const COMPUTER = { halfWidth: 0.22, halfDepth: 0.2, bottom: 0.75, top: 1.13 };
/** The keyboard in front of it. */
export const KEYS = { halfWidth: 0.2, from: 0.23, to: 0.37, height: 0.025 };

/** Matches the order of DOORWAYS in engine/rooms.ts. */
export const DOOR_ANGLES = [0, 240, 120] as const;
export const WALL_ANGLES = [60, 180, 300] as const;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** A point by wall: out from the centre, then along the wall clockwise from its middle. */
export function at(angle: number, out: number, along: number): Point {
  const c = Math.cos(radians(angle));
  const s = Math.sin(radians(angle));
  return [c * out - s * along, s * out + c * along];
}

/** The reverse of `at`. */
export function against(angle: number, x: number, z: number): { out: number; along: number } {
  const c = Math.cos(radians(angle));
  const s = Math.sin(radians(angle));
  return { out: c * x + s * z, along: c * z - s * x };
}

/** Half the length of a wall line at this distance from the centre. */
export const halfSide = (out: number) => out * TAN30;

/** Turns a position along a stair leg into a position along its wall. */
export const legToWall = (position: number) => position - LEG / 2;

/** Step number, 0 at the lower floor to 25 at the upper, on flight 0, 1 or 2. */
export function stepAt(flight: number, x: number, z: number): number {
  const first = against(WALL_ANGLES[flight]!, x, z);
  const second = against(WALL_ANGLES[flight]! + 60, x, z);
  if (first.out >= second.out) {
    const position = first.along + LEG / 2;
    if (position >= LANDING_FROM) return LANDING_STEP;
    return Math.max(0, Math.floor((position - STAIR_START) / TREAD + 1e-9) + 1);
  }
  const position = second.along + LEG / 2;
  if (position < LANDING_TO) return LANDING_STEP;
  return Math.min(STEPS, LANDING_STEP + Math.floor((position - LANDING_TO) / TREAD + 1e-9) + 1);
}

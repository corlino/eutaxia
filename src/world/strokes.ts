import { LIMITS, type Surface } from '../../server/shared.ts';
import { lightOn } from './lightmap.ts';
import { isDeskSide, isUpright, isWall, normalOf, onSurface } from './surfaces.ts';

/** Strokes are saved in whole steps of 2 mm. */
const UNIT = 0.002;
/** Usual width of a line, in the same units. Saved widths are in tenths of them. */
export const LINE = 5.5;
const HALF_WIDTH = (LINE * UNIT) / 2;
const halfOf = (width: number | undefined) => (width === undefined ? HALF_WIDTH : (width * UNIT) / 20);
/** Points nearer than this to the line between their neighbours are dropped, in units. */
const TOLERANCE = 0.8;

export const toUnits = (metres: number) => Math.round(metres / UNIT);

/** How far a width may be from the truth, in tenths of a unit, before its point is kept. */
const WIDTH_TOLERANCE = 5;

/** Which points are needed: dropping the rest makes no visible difference, and usually removes most of a stroke. */
function needed(stroke: readonly number[], widths?: readonly number[], tolerance = TOLERANCE): Uint8Array {
  const count = stroke.length / 2;
  const keep = new Uint8Array(count);
  keep[0] = keep[count - 1] = 1;
  const spans: [number, number][] = [[0, count - 1]];
  while (spans.length) {
    const [a, b] = spans.pop()!;
    const ax = stroke[a * 2]!;
    const ay = stroke[a * 2 + 1]!;
    const dx = stroke[b * 2]! - ax;
    const dy = stroke[b * 2 + 1]! - ay;
    const length = dx * dx + dy * dy;
    let worst = 1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = stroke[i * 2]! - ax;
      const py = stroke[i * 2 + 1]! - ay;
      const t = length ? Math.min(1, Math.max(0, (px * dx + py * dy) / length)) : 0;
      let off = Math.hypot(px - dx * t, py - dy * t) / tolerance;
      if (widths) off = Math.max(off, Math.abs(widths[i]! - widths[a]! - (widths[b]! - widths[a]!) * t) / WIDTH_TOLERANCE);
      if (off > worst) [worst, at] = [off, i];
    }
    if (at > 0) {
      keep[at] = 1;
      spans.push([a, at], [at, b]);
    }
  }
  return keep;
}

export function simplify(stroke: number[], widths?: number[]): { stroke: number[]; widths?: number[] } {
  const keep = needed(stroke, widths);
  return { stroke: stroke.filter((_, i) => keep[i >> 1]), ...(widths && { widths: widths.filter((_, i) => keep[i]) }) };
}

/** Lines on one surface, with a width for each point if they have any. */
export interface Lines {
  strokes: number[][];
  widths?: number[][];
}

/** Splits a long session into parts the API accepts. A stroke that is too long is cut where it stands. */
export function inParts({ strokes, widths }: Lines): Lines[] {
  const parts: Lines[] = [];
  const empty = (): Lines => ({ strokes: [], ...(widths && { widths: [] }) });
  let part = empty();
  let points = 0;
  const most = LIMITS.points * 2;
  strokes.forEach((whole, index) => {
    for (let from = 0; from === 0 || from < whole.length - 2; from += most - 2) {
      const stroke = whole.slice(from, from + most);
      if (part.strokes.length === LIMITS.strokes || points + stroke.length > most) {
        parts.push(part);
        part = empty();
        points = 0;
      }
      part.strokes.push(stroke);
      if (widths) part.widths!.push(widths[index]!.slice(from / 2, from / 2 + stroke.length / 2));
      points += stroke.length;
    }
  });
  if (part.strokes.length) parts.push(part);
  return parts;
}

/** Each surface is marked in its own colour, much darker or lighter: as if scratched into it. */
const linear = (hex: string) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}) as [number, number, number];
const PENS = {
  sandstone: linear('#4A2E17'),
  stone: linear('#CFC3AE'),
  walnut: linear('#C2925F'),
};
export const penFor = (surface: Surface) => (isWall(surface) ? PENS.sandstone : surface.startsWith('desk') ? PENS.walnut : PENS.stone);

export interface Ink {
  positions: number[];
  normals: number[];
  colors: number[];
  /** Where each corner finds its light. */
  lights: number[];
  /** Light kept here instead, where `lights` is -1. */
  baked: number[];
  /** Three corners for each triangle. */
  index: number[];
}
export const noInk = (): Ink => ({ positions: [], normals: [], colors: [], lights: [], baked: [], index: [] });

const CORNERS = Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)] as const);

/** Lines for a room seen from afar: fewer points, no rounded joins, and never thinner than `least` metres, or they would vanish. */
export function addFarInk(ink: Ink, surface: Surface, { strokes, widths }: Lines, isolated: boolean, least: number) {
  const thinnest = (least / UNIT) * 10;
  const lines: Required<Lines> = { strokes: [], widths: [] };
  strokes.forEach((stroke, index) => {
    const keep = needed(stroke, undefined, (least / UNIT) * 0.4);
    lines.strokes.push(stroke.filter((_, i) => keep[i >> 1]));
    lines.widths.push(Array.from({ length: stroke.length / 2 }, (_, i) => Math.max(thinnest, widths?.[index]?.[i] ?? LINE * 10)).filter((_, i) => keep[i]));
  });
  addInk(ink, surface, lines, isolated, undefined, false);
}

/** Turns gentler than this (the cosine of about 37 degrees) are bent. Sharper ones get a round join. */
const GENTLE = 0.8;

/** Adds lines as flat ribbons lying on their surface: two corners for each point, with round ends and round sharp turns. */
export function addInk(ink: Ink, surface: Surface, { strokes, widths }: Lines, isolated = false, sideLight?: (surface: Surface, u: number, v: number) => readonly [number, number, number], rounded = true) {
  const [nx, ny, nz] = normalOf(surface);
  const [red, green, blue] = penFor(surface);
  const upright = isUpright(surface);
  // Triangles are listed so they face the player, which decides how they are lit.
  const side = upright ? 1 : -1;
  const aside = isDeskSide(surface) ? sideLight : undefined;
  const corner = (u: number, v: number) => {
    const [x, y, z] = onSurface(surface, u, v);
    const [lu, lv] = lightOn(surface, u, v, isolated);
    const [amber, olive, shade] = aside?.(surface, u, v) ?? [0, 0, 0];
    ink.positions.push(x, y, z);
    ink.normals.push(nx, ny, nz);
    ink.colors.push(red, green, blue);
    ink.lights.push(lu, lv);
    ink.baked.push(amber, olive, shade);
    return ink.positions.length / 3 - 1;
  };
  const round = (u: number, v: number, half: number) => {
    const first = ink.positions.length / 3;
    for (const [cu, cv] of CORNERS) corner(u + cu * half, v + cv * half);
    for (let k = 1; k < 5; k++) ink.index.push(first, first + (upright ? k : k + 1), first + (upright ? k + 1 : k));
  };
  /** Both edges of the line at a point. Returns the first, and the second follows it. */
  const edges = (u: number, v: number, su: number, sv: number) => {
    const first = corner(u + su, v + sv);
    corner(u - su, v - sv);
    return first;
  };
  strokes.forEach((stroke, index) => {
    const count = stroke.length / 2;
    let u = stroke[0]! * UNIT;
    let v = stroke[1]! * UNIT;
    let half = halfOf(widths?.[index]?.[0]);
    /** Direction so far, and the edges the next stretch starts from. */
    let du = 0;
    let dv = 0;
    let last = -1;
    const end = () => {
      if (last >= 0) {
        const here = edges(u, v, -dv * half * side, du * half * side);
        ink.index.push(last, last + 1, here + 1, last, here + 1, here);
      }
      // A single dot has only its round end.
      if (rounded || last < 0) round(u, v, half);
    };
    for (let i = 1; i < count; i++) {
      const toU = stroke[i * 2]! * UNIT;
      const toV = stroke[i * 2 + 1]! * UNIT;
      const length = Math.hypot(toU - u, toV - v);
      if (!length) continue;
      const nextU = (toU - u) / length;
      const nextV = (toV - v) / length;
      const turn = du * nextU + dv * nextV;
      if (last < 0) {
        if (rounded) round(u, v, half);
        last = edges(u, v, -nextV * half * side, nextU * half * side);
      } else if (turn > GENTLE) {
        const wide = (half * side) / (1 + turn);
        const here = edges(u, v, -(dv + nextV) * wide, (du + nextU) * wide);
        ink.index.push(last, last + 1, here + 1, last, here + 1, here);
        last = here;
      } else {
        end();
        last = edges(u, v, -nextV * half * side, nextU * half * side);
      }
      [u, v, du, dv] = [toU, toV, nextU, nextV];
      half = halfOf(widths?.[index]?.[i]);
    }
    end();
  });
}

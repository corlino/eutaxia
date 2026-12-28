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
}
export const noInk = (): Ink => ({ positions: [], normals: [], colors: [], lights: [], baked: [] });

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

/** Adds lines as flat ribbons with rounded joins, lying on their surface. */
export function addInk(ink: Ink, surface: Surface, { strokes, widths }: Lines, isolated = false, sideLight?: (surface: Surface, u: number, v: number) => readonly [number, number, number], rounded = true) {
  const normal = normalOf(surface);
  const color = penFor(surface);
  const upright = isUpright(surface);
  const corner = (u: number, v: number) => {
    ink.positions.push(...onSurface(surface, u, v));
    ink.normals.push(...normal);
    ink.colors.push(...color);
    ink.lights.push(...lightOn(surface, u, v, isolated));
    ink.baked.push(...((isDeskSide(surface) && sideLight?.(surface, u, v)) || [0, 0, 0]));
  };
  strokes.forEach((stroke, index) => {
    for (let i = 0; i < stroke.length; i += 2) {
      const half = halfOf(widths?.[index]?.[i / 2]);
      const u = stroke[i]! * UNIT;
      const v = stroke[i + 1]! * UNIT;
      // A single dot has only its round end.
      if (rounded || stroke.length === 2) for (let k = 1; k < 5; k++) {
        // Listed so the triangle faces the player, which decides how it is lit.
        const [b, c] = upright ? [k, k + 1] : [k + 1, k];
        for (const [cu, cv] of [CORNERS[0]!, CORNERS[b]!, CORNERS[c]!]) corner(u + cu * half, v + cv * half);
      }
      if (i + 3 >= stroke.length) continue;
      const nu = stroke[i + 2]! * UNIT;
      const nv = stroke[i + 3]! * UNIT;
      const length = Math.hypot(nu - u, nv - v);
      if (!length) continue;
      const side = upright ? 1 : -1;
      const next = halfOf(widths?.[index]?.[i / 2 + 1]);
      const [su, sv] = [(-(nv - v) / length) * side, ((nu - u) / length) * side];
      const [ru, rv, tu, tv] = [su * half, sv * half, su * next, sv * next];
      for (const [a, b] of [[u + ru, v + rv], [u - ru, v - rv], [nu - tu, nv - tv], [u + ru, v + rv], [nu - tu, nv - tv], [nu + tu, nv + tv]] as const) corner(a, b);
    }
  });
}

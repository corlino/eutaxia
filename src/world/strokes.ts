import { LIMITS, type Surface } from '../../server/shared.ts';
import { lightOn } from './lightmap.ts';
import { isUpright, isWall, normalOf, onSurface } from './surfaces.ts';

/** Strokes are saved in whole steps of 2 mm. */
const UNIT = 0.002;
/** Width of a line, in the same units. */
export const LINE = 5.5;
const HALF_WIDTH = (LINE * UNIT) / 2;
/** Points nearer than this to the line between their neighbours are dropped, in units. */
const TOLERANCE = 0.8;

export const toUnits = (metres: number) => Math.round(metres / UNIT);

/** Drops points that make no visible difference, which usually removes most of a stroke. */
export function simplify(stroke: number[]): number[] {
  const count = stroke.length / 2;
  if (count < 3) return stroke;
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
    let worst = TOLERANCE;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = stroke[i * 2]! - ax;
      const py = stroke[i * 2 + 1]! - ay;
      const t = length ? Math.min(1, Math.max(0, (px * dx + py * dy) / length)) : 0;
      const off = Math.hypot(px - dx * t, py - dy * t);
      if (off > worst) [worst, at] = [off, i];
    }
    if (at > 0) {
      keep[at] = 1;
      spans.push([a, at], [at, b]);
    }
  }
  return stroke.filter((_, i) => keep[i >> 1]);
}

/** Splits a long session into parts the API accepts. A stroke that is too long is cut where it stands. */
export function inParts(strokes: number[][]): number[][][] {
  const parts: number[][][] = [];
  let part: number[][] = [];
  let points = 0;
  const most = LIMITS.points * 2;
  for (const whole of strokes) {
    for (let from = 0; from === 0 || from < whole.length - 2; from += most - 2) {
      const stroke = whole.slice(from, from + most);
      if (part.length === LIMITS.strokes || points + stroke.length > most) {
        parts.push(part);
        part = [];
        points = 0;
      }
      part.push(stroke);
      points += stroke.length;
    }
  }
  if (part.length) parts.push(part);
  return parts;
}

/** Soot on sandstone, chalk on grey stone and walnut, as in the art direction. In linear light. */
const SOOT = [0.011, 0.007, 0.006] as const;
const CHALK = [0.807, 0.753, 0.645] as const;

export interface Ink {
  positions: number[];
  normals: number[];
  colors: number[];
  /** Where each corner finds its light. */
  lights: number[];
}
export const noInk = (): Ink => ({ positions: [], normals: [], colors: [], lights: [] });

const CORNERS = Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3) * HALF_WIDTH, Math.sin((i * Math.PI) / 3) * HALF_WIDTH] as const);

/** Adds strokes as flat ribbons with rounded joins, lying on their surface. */
export function addInk(ink: Ink, surface: Surface, strokes: number[][], isolated = false) {
  const normal = normalOf(surface);
  const color = isWall(surface) ? SOOT : CHALK;
  const upright = isUpright(surface);
  const corner = (u: number, v: number) => {
    ink.positions.push(...onSurface(surface, u, v));
    ink.normals.push(...normal);
    ink.colors.push(...color);
    ink.lights.push(...lightOn(surface, u, v, isolated));
  };
  for (const stroke of strokes) {
    for (let i = 0; i < stroke.length; i += 2) {
      const u = stroke[i]! * UNIT;
      const v = stroke[i + 1]! * UNIT;
      for (let k = 1; k < 5; k++) {
        // Listed so the triangle faces the player, which decides how it is lit.
        const [b, c] = upright ? [k, k + 1] : [k + 1, k];
        for (const [cu, cv] of [CORNERS[0]!, CORNERS[b]!, CORNERS[c]!]) corner(u + cu, v + cv);
      }
      if (i + 3 >= stroke.length) continue;
      const nu = stroke[i + 2]! * UNIT;
      const nv = stroke[i + 3]! * UNIT;
      const length = Math.hypot(nu - u, nv - v);
      if (!length) continue;
      const su = (-(nv - v) / length) * HALF_WIDTH;
      const sv = ((nu - u) / length) * HALF_WIDTH;
      const side = upright ? 1 : -1;
      const [ru, rv] = [su * side, sv * side];
      for (const [a, b] of [[u + ru, v + rv], [u - ru, v - rv], [nu - ru, nv - rv], [u + ru, v + rv], [nu - ru, nv - rv], [nu + ru, nv + rv]] as const) corner(a, b);
    }
  }
}

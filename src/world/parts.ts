import {
  against, ARCH, archTop, at, BALCONY, BOOK, bookPlace, BRACKETS, CASE, CASING, CEILING, CEILING_BEAM, COLUMN_DISTANCE, COMPUTER, CORE, CORNICE, DESK, DOOR_ANGLES,
  DOOR_HALF, DOOR_HEIGHT, DRUMS, FRAME_DEPTH, GATEWAY_HALF, halfSide, KEYS, LANDING_FROM, LANDING_STEP, LANDING_TO, LANTERN, LEG, LEG_ONE_STEPS, legToWall,
  RAIL_HEIGHT, RISER, SLAB, SPACING, STAIR_END, STAIR_IN, STAIR_START, STAR, STEPS, TREAD, TREAD_THICKNESS, WALL_ANGLES, WALL_IN, WALL_OUT, type Point,
} from './plan.ts';
import { BOOKS_PER_ROOM, SHELVES } from '../engine/constants.ts';
import { lightOnShelf } from './lightmap.ts';
import { M, type Material } from './materials.ts';
import { Solids, type Level } from './solids.ts';

const ANGLES = [0, 60, 120, 180, 240, 300];
const isDoor = (angle: number) => (DOOR_ANGLES as readonly number[]).includes(angle);
const NO_ENDS = { top: false, bottom: false };

/** A block between two distances from the centre, cut to meet its neighbours at the corners. */
const band = (angle: number, inner: number, outer: number, from = -Infinity, to = Infinity): Point[] => {
  const clamp = (out: number, v: number) => Math.min(halfSide(out), Math.max(-halfSide(out), v));
  return [at(angle, inner, clamp(inner, from)), at(angle, inner, clamp(inner, to)), at(angle, outer, clamp(outer, to)), at(angle, outer, clamp(outer, from))];
};
/** A square post. */
function post(s: Solids, [x, z]: Point, [ux, uz]: Point, size: number, low: number, high: number, material: Material) {
  const [a, b] = [(ux * size) / 2, (uz * size) / 2];
  s.prism([[x - a - b, z - b + a], [x + a - b, z + b + a], [x + a + b, z + b - a], [x - a + b, z - b - a]], low, high, material, { bottom: false });
}

/** Timber posts and rails with a bronze lattice, the same on balconies, bridges and stairwells. */
function railing(s: Solids, a: Point, b: Point) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const along = (metres: number): Point => [a[0] + ((b[0] - a[0]) * metres) / length, a[1] + ((b[1] - a[1]) * metres) / length];
  const rail = (from: number, to: number, y: number, width: number, height: number, material: Material) => s.bar(along(from), y, along(to), y, width, height, material);
  rail(0, length, RAIL_HEIGHT - 0.04, 0.09, 0.08, M.walnut);
  if (s.level === 2) return rail(0, length, 0.5, 0.03, 0.05, M.bronze);
  rail(0, length, 0.93, 0.03, 0.03, M.bronze);
  rail(0, length, 0.12, 0.05, 0.05, M.walnut);
  const panels = Math.max(1, Math.round(length / 1.25));
  const wide = length / panels;
  const direction: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  for (let i = 0; i <= panels; i += 1) post(s, along(i * wide), direction, 0.085, 0, RAIL_HEIGHT + 0.07, M.walnut);
  if (s.level === 1) return rail(0, length, 0.5, 0.02, 0.03, M.bronze);
  const thin = 0.018;
  const stick = (metres: number, low: number, high: number) => {
    const [x, z] = along(metres);
    const [ux, uz] = [(direction[0] * thin) / 2, (direction[1] * thin) / 2];
    s.prism([[x - ux - uz, z - uz + ux], [x + ux - uz, z + uz + ux], [x + ux + uz, z + uz - ux], [x - ux + uz, z - uz - ux]], low, high, M.bronze, NO_ENDS);
  };
  for (let i = 0; i < panels; i++) {
    const [left, right] = [i * wide, (i + 1) * wide];
    const [from, to] = [left + wide * 0.24, right - wide * 0.24];
    const inner = left + wide * 0.6;
    for (const y of [0.3, 0.75]) rail(from, to, y, thin, thin, M.bronze);
    rail(left, from, 0.525, thin, thin, M.bronze);
    rail(to, right, 0.525, thin, thin, M.bronze);
    for (const x of [from, to, inner]) stick(x, 0.3, 0.75);
    stick((left + right) / 2, 0.75, 0.93);
    stick((left + right) / 2, 0.12, 0.3);
  }
}

/** Slim bronze posts under a timber handrail, following a flight. */
function handrail(s: Solids, a: Point, lowA: number, b: Point, lowB: number) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 0.05) return;
  s.bar(a, lowA + RAIL_HEIGHT - 0.04, b, lowB + RAIL_HEIGHT - 0.04, 0.07, 0.06, M.walnut);
  if (s.level === 2) return;
  s.bar(a, lowA + 0.6, b, lowB + 0.6, 0.025, 0.025, M.bronze);
  if (s.level === 1) return;
  const gaps = Math.max(1, Math.round(length / 0.6));
  for (let i = 0; i <= gaps; i++) {
    const t = i / gaps;
    const low = lowA + (lowB - lowA) * t;
    post(s, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [(b[0] - a[0]) / length, (b[1] - a[1]) / length], 0.028, low - 0.02, low + RAIL_HEIGHT - 0.06, M.bronze);
  }
}

function stairs(s: Solids, angle: number) {
  const tread = (turn: number, step: number, from: number, to: number) =>
    s.prism(band(angle + turn, STAIR_IN, WALL_IN, legToWall(from), legToWall(to)), step * RISER - TREAD_THICKNESS, step * RISER, M.floor);
  const slope = (turn: number, from: number, low: number, to: number, high: number) =>
    s.bar(at(angle + turn, (STAIR_IN + WALL_IN) / 2, legToWall(from)), low * RISER - 0.1, at(angle + turn, (STAIR_IN + WALL_IN) / 2, legToWall(to)), high * RISER - 0.1, WALL_IN - STAIR_IN, 0.2, M.floor);
  if (s.level === 0) {
    for (let i = 0; i < LEG_ONE_STEPS; i++) tread(0, i + 1, STAIR_START + i * TREAD, STAIR_START + (i + 1) * TREAD);
    for (let i = 0; LANDING_STEP + 1 + i < STEPS; i++) tread(60, LANDING_STEP + 1 + i, LANDING_TO + i * TREAD, LANDING_TO + (i + 1) * TREAD);
  } else {
    slope(0, STAIR_START, 0.5, LANDING_FROM, LANDING_STEP);
    slope(60, LANDING_TO, LANDING_STEP, STAIR_END, STEPS);
  }
  tread(0, LANDING_STEP, LANDING_FROM, LEG * 2);
  tread(60, LANDING_STEP, -LEG, LANDING_TO);
  const landing = LANDING_STEP * RISER;
  const corner = at(angle, STAIR_IN, halfSide(STAIR_IN));
  const legOneEnd = at(angle, STAIR_IN, legToWall(LANDING_FROM));
  const legTwoStart = at(angle + 60, STAIR_IN, legToWall(LANDING_TO));
  handrail(s, at(angle, STAIR_IN, legToWall(STAIR_START)), RISER, legOneEnd, landing);
  if (s.level === 0) {
    handrail(s, legOneEnd, landing, corner, landing);
    s.bar(corner, landing + RAIL_HEIGHT - 0.04, legTwoStart, landing + RAIL_HEIGHT - 0.04, 0.07, 0.06, M.walnut);
  }
  handrail(s, legTwoStart, landing, at(angle + 60, STAIR_IN, legToWall(STAIR_END)), STEPS * RISER);
}

/** The arch, its frame, and the star. Worn by all six walls. */
function gateway(s: Solids, angle: number) {
  const front = WALL_OUT + FRAME_DEPTH;
  const { spring, ring } = ARCH;
  for (const side of [-1, 1]) s.plate(angle, [[side * GATEWAY_HALF, 0], [side * (GATEWAY_HALF - ring), 0], [side * (GATEWAY_HALF - ring), spring], [side * GATEWAY_HALF, spring]], WALL_OUT, front, M.sandstone);
  const pieces = [22, 10, 6][s.level]!;
  const place = (i: number, inset: number) => {
    const along = -(GATEWAY_HALF - inset) * Math.cos((i / pieces) * Math.PI);
    return [along, archTop(along, inset)] as const;
  };
  for (let i = 0; i < pieces; i++) s.plate(angle, [place(i, 0), place(i + 1, 0), place(i + 1, ring), place(i, ring)], WALL_OUT, front, M.sandstone);
  if (s.level === 2) return;
  const spike = (turn: number, radius: number) => [Math.cos(turn) * radius, STAR.y + Math.sin(turn) * radius] as const;
  if (s.level === 1) return s.plate(angle, Array.from({ length: 8 }, (_, i) => spike((i * Math.PI) / 4, STAR.radius * 0.9)), WALL_OUT, WALL_OUT + 0.03, M.jade);
  for (const lean of [0, Math.PI / 4]) for (let i = 0; i < 4; i++) {
    const [a, b] = [lean + (i * Math.PI) / 2, lean + ((i + 1) * Math.PI) / 2];
    s.plate(angle, [spike(a, STAR.radius), spike(b, STAR.radius), spike(b, STAR.radius - 0.065), spike(a, STAR.radius - 0.065)], WALL_OUT, WALL_OUT + (lean ? 0.035 : 0.045), M.jade);
  }
  s.plate(angle, Array.from({ length: 8 }, (_, i) => spike(((i + 0.5) * Math.PI) / 4, 0.065)), WALL_OUT, WALL_OUT + 0.05, M.bronze);
}

const board = (from: number, to: number, low: number, high: number) => [[from, low], [to, low], [to, high], [from, high]] as const;

function bookcaseWall(s: Solids, angle: number) {
  const back = WALL_OUT - CASE.depth;
  s.prism(band(angle, WALL_IN, back), 0, CEILING, M.sandstone, NO_ENDS);
  s.prism(band(angle, back, WALL_OUT, -Infinity, -CASE.half), 0, CEILING, M.sandstone, NO_ENDS);
  s.prism(band(angle, back, WALL_OUT, CASE.half), 0, CEILING, M.sandstone, NO_ENDS);
  s.prism(band(angle, back, WALL_OUT, -CASE.half, CASE.half), CASE.top, CEILING, M.sandstone, { top: false });
  s.prism(band(angle, back, WALL_OUT + 0.06, -GATEWAY_HALF + ARCH.ring, GATEWAY_HALF - ARCH.ring), 0, CASE.bottom, M.floor, { bottom: false });
  for (const side of [-1, 1]) s.plate(angle, board(side * CASE.half, side * (GATEWAY_HALF - ARCH.ring), CASE.bottom, CASE.top), WALL_OUT, WALL_OUT + 0.06, M.walnut);
  s.plate(angle, board(-GATEWAY_HALF, GATEWAY_HALF, CASE.top, ARCH.spring), WALL_OUT, WALL_OUT + 0.15, M.walnut);
  if (s.level > 0) return s.plate(angle, board(-CASE.half, CASE.half, CASE.bottom, CASE.top), back, BOOK.face, M.shelves);
  s.prism(band(angle, back, back + 0.01, -CASE.half, CASE.half), CASE.bottom, CASE.top, M.walnut, NO_ENDS);
  for (let i = 0; i <= SHELVES; i++) {
    const low = CASE.bottom + i * CASE.pitch;
    s.prism(band(angle, back, WALL_OUT, -CASE.half, CASE.half), low, low + CASE.board, M.walnut);
  }
}

function doorWall(s: Solids, angle: number) {
  const inside = WALL_IN - CASING.depth;
  const outside = WALL_OUT + CASING.depth;
  s.prism(band(angle, WALL_IN, WALL_OUT, -Infinity, -DOOR_HALF), 0, CEILING, M.sandstone, NO_ENDS);
  s.prism(band(angle, WALL_IN, WALL_OUT, DOOR_HALF), 0, CEILING, M.sandstone, NO_ENDS);
  s.prism(band(angle, WALL_IN, WALL_OUT, -DOOR_HALF, DOOR_HALF), DOOR_HEIGHT, CEILING, M.sandstone, NO_ENDS);
  // Timber lines the opening and laps over both faces of the wall.
  const wide = DOOR_HALF + CASING.width;
  for (const side of [-1, 1]) {
    s.prism(band(angle, inside, outside, Math.min(side * wide, side * (DOOR_HALF - 0.01)), Math.max(side * wide, side * (DOOR_HALF - 0.01))), 0, DOOR_HEIGHT, M.walnut, NO_ENDS);
  }
  const lintel = wide + (s.level === 0 ? CASING.lap : 0);
  s.prism(band(angle, inside - 0.01, outside + 0.03, -lintel, lintel), DOOR_HEIGHT - 0.01, DOOR_HEIGHT + CASING.top, M.walnut);
}

/** Three tiers of timber stepping out from a wall or a column to carry the balcony above. */
function brackets(s: Solids, angle: number, from: number, along: number) {
  const beam = (a: number, alongA: number, b: number, alongB: number, y: number, size: number) => s.bar(at(angle, a, alongA), y, at(angle, b, alongB), y, size, size, M.walnut, true);
  if (s.level === 1) {
    beam(from, along, from + 0.8, along, 4.02, 0.12);
    return beam(from + 0.75, along - 0.5, from + 0.75, along + 0.5, 4.08, 0.1);
  }
  for (let tier = 0; tier < 3; tier++) {
    const y = BRACKETS.low + 0.06 + tier * 0.2;
    const out = from + 0.2 + tier * 0.29;
    const half = 0.26 + tier * 0.11;
    beam(from, along, out + 0.09, along, y, 0.11);
    beam(out, along - half, out, along + half, y + 0.06, 0.09);
    for (const side of [-1, 1]) beam(out - 0.065, along + side * (half - 0.05), out + 0.065, along + side * (half - 0.05), y + 0.13, 0.09);
  }
}

/** Bronze and glass, hung from a bracket just above head height. */
function lantern(s: Solids, angle: number, along: number) {
  const { out, low, high, radius } = LANTERN;
  const [x, z] = at(angle, out, along);
  if (s.level > 0) return s.drum(x, z, 4, radius * 0.75, radius * 0.75, low, high, M.amber);
  s.drum(x, z, 6, 0.09, 0.09, low + 0.06, high - 0.07, M.amber, NO_ENDS);
  s.drum(x, z, 6, radius - 0.02, radius - 0.02, low, low + 0.05, M.bronze);
  s.drum(x, z, 6, radius + 0.02, radius * 0.75, high - 0.07, high, M.bronze);
  s.drum(x, z, 6, 0.06, 0.06, high, high + 0.05, M.bronze);
  s.drum(x, z, 4, 0.014, 0.014, high + 0.05, BRACKETS.low + 0.05, M.bronze, NO_ENDS);
  for (let i = 0; i < 6; i++) {
    const turn = ((i + 0.5) / 6) * Math.PI * 2;
    s.drum(x + Math.cos(turn) * (radius - 0.035), z + Math.sin(turn) * (radius - 0.035), 4, 0.01, 0.01, low + 0.05, high - 0.07, M.bronze, NO_ENDS);
  }
}

/** Nested cane drums around a tall glowing core, stepped like the eaves outside. */
function roomLantern(s: Solids) {
  s.drum(0, 0, s.level ? 6 : 14, CORE.radius, CORE.radius, CORE.low, CORE.high, M.olive);
  if (s.level === 2) return;
  s.drum(0, 0, 12, 0.2, 0.24, CEILING - 0.12, CEILING, M.bronze, { top: false });
  s.drum(0, 0, 6, 0.035, 0.035, CORE.high, CEILING - 0.1, M.bronze, NO_ENDS);
  const hoop = (radius: number, y: number, sides: number) => {
    const p = (i: number, r: number): Point => [Math.cos((i / sides) * Math.PI * 2) * r, Math.sin((i / sides) * Math.PI * 2) * r];
    for (let i = 0; i < sides; i++) s.prism([p(i, radius), p(i + 1, radius), p(i + 1, radius - 0.035), p(i, radius - 0.035)], y, y + 0.045, M.cane);
  };
  for (const [radius, low, high] of DRUMS) {
    const sides = s.level ? 10 : Math.max(16, Math.round(radius * 36));
    hoop(radius, low, sides);
    hoop(radius, high - 0.045, sides);
    if (s.level) continue;
    const slats = Math.round(radius * 38);
    for (let i = 0; i < slats; i++) {
      const turn = (i / slats) * Math.PI * 2;
      s.drum(Math.cos(turn) * (radius - 0.018), Math.sin(turn) * (radius - 0.018), 4, 0.011, 0.011, low + 0.04, high - 0.04, M.cane, NO_ENDS);
    }
    // Spokes hold each drum to the core.
    for (let i = 0; i < 6; i++) {
      const turn = ((i + radius) / 6) * Math.PI * 2;
      s.bar([Math.cos(turn) * CORE.radius, Math.sin(turn) * CORE.radius], high - 0.03, [Math.cos(turn) * (radius - 0.02), Math.sin(turn) * (radius - 0.02)], high - 0.03, 0.014, 0.014, M.cane);
    }
  }
}

function column(s: Solids, angle: number) {
  const [x, z] = at(angle, COLUMN_DISTANCE, 0);
  const sides = [16, 10, 6][s.level]!;
  const drum = (radius: number, low: number, high: number, material: Material = M.limestone, ends = {}) => s.drum(x, z, sides, radius, radius, low, high, material, ends);
  // Anything wider than 0.575 would come through the corner of the room inside.
  if (s.level === 2) return drum(0.5, 0, CEILING, M.limestone, NO_ENDS);
  drum(0.57, 0, 0.14, M.limestone, { bottom: false });
  drum(0.535, 0.14, 0.28, M.limestone, { bottom: false });
  drum(0.47, 0.28, 3.16, M.limestone, NO_ENDS);
  drum(0.545, 3.16, 3.27);
  drum(0.52, 3.27, 3.39, M.jade, NO_ENDS);
  drum(0.56, 3.39, 3.51);
  drum(0.47, 3.51, CEILING, M.limestone, NO_ENDS);
}

/** Everything both kinds of room share, apart from the floor. */
export function roomShell(level: Level): Solids {
  const s = new Solids(level);
  for (const angle of ANGLES) {
    if (isDoor(angle)) doorWall(s, angle);
    else {
      bookcaseWall(s, angle);
      if (level < 2) railing(s, at(angle, STAIR_IN, legToWall(STAIR_START)), at(angle, STAIR_IN, legToWall(STAIR_END)));
      stairs(s, angle);
    }
    gateway(s, angle);
    s.prism(band(angle, WALL_OUT, WALL_OUT + 0.08), CORNICE + 0.1, CEILING, M.limestone, { top: false });
    s.prism(band(angle, WALL_OUT, WALL_OUT + 0.045), CORNICE, CORNICE + 0.1, M.jade, { top: false });
    s.prism(band(angle, BALCONY - 0.17, BALCONY - 0.01), CEILING - 0.17, CEILING, M.walnut, { top: false });
    const { low, depth } = CEILING_BEAM;
    if (level < 2) {
      s.prism(band(angle, STAIR_IN - depth, STAIR_IN), low + 0.13, CEILING, M.walnut, { top: false });
      s.prism(band(angle, STAIR_IN - depth + 0.03, STAIR_IN - 0.03), low + 0.06, low + 0.13, M.jade, NO_ENDS);
      s.prism(band(angle, STAIR_IN - depth, STAIR_IN), low, low + 0.06, M.walnut);
      for (const along of BRACKETS.along) brackets(s, angle, WALL_OUT, along);
      brackets(s, angle + 30, COLUMN_DISTANCE + 0.5, 0);
    }
    for (const side of [-1, 1]) lantern(s, angle, side * LANTERN.along);
    column(s, angle + 30);
  }
  roomLantern(s);
  return s;
}

/** A tiled eave along part of a balcony edge, turning up toward the corners. */
function eave(s: Solids, angle: number, gap: number) {
  const pieces = [14, 6, 2][s.level]!;
  const deep = [4, 2, 1][s.level]!;
  const DEPTH = 0.85;
  const place = (side: number, g: number, t: number, under: number) => {
    const out = BALCONY - 0.02 + DEPTH * t;
    const half = halfSide(out);
    const along = side * (gap + (half - gap) * g);
    const lift = 0.5 * t * Math.pow(Math.abs(along) / half, 5);
    const [x, z] = at(angle, out, along);
    return { p: [x, -0.05 - 0.34 * t * (1.35 - 0.35 * t) + lift - under, z] as const, uv: [along, t * DEPTH] as const };
  };
  const [ox, oz] = at(angle, 1, 0);
  const sheet = (corners: { p: readonly [number, number, number]; uv: readonly [number, number] }[], toward: readonly [number, number, number], material: Material) => {
    const [a, b, , d] = corners.map(({ p }): readonly number[] => p) as [number[], number[], number[], number[]];
    const u = b.map((q, i) => q - a[i]!);
    const v = d.map((w, i) => w - a[i]!);
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const size = Math.hypot(...n) * (n[0]! * toward[0] + n[1]! * toward[1] + n[2]! * toward[2] < 0 ? -1 : 1);
    if (Math.abs(size) < 1e-9) return;
    s.face(corners.map(({ p }) => p), [n[0]! / size, n[1]! / size, n[2]! / size], material, corners.map(({ uv }) => uv));
  };
  for (const side of [-1, 1]) for (let i = 0; i < pieces; i++) {
    const [g, h] = [i / pieces, (i + 1) / pieces];
    for (let j = 0; j < deep; j++) {
      const [t, w] = [j / deep, (j + 1) / deep];
      sheet([place(side, g, t, 0), place(side, h, t, 0), place(side, h, w, 0), place(side, g, w, 0)], [0, 1, 0], M.tile);
    }
    for (let j = 0; j < Math.ceil(deep / 2); j++) {
      const [t, w] = [j / Math.ceil(deep / 2), (j + 1) / Math.ceil(deep / 2)];
      sheet([place(side, g, t, 0.07), place(side, h, t, 0.07), place(side, h, w, 0.07), place(side, g, w, 0.07)], [0, -1, 0], M.tile);
    }
    sheet([place(side, g, 1, 0), place(side, h, 1, 0), place(side, h, 1, 0.07), place(side, g, 1, 0.07)], [ox, 0, oz], M.tile);
  }
  if (s.level > 0) return;
  // Round tile ends along the lip.
  const half = halfSide(BALCONY - 0.02 + DEPTH);
  const count = Math.floor((half - gap) / 0.28);
  for (const side of [-1, 1]) for (let i = 0; i <= count; i++) {
    const g = ((i + 0.5) * 0.28) / (half - gap);
    if (g > 0.98) continue;
    const { p: [x, y, z] } = place(side, g, 1, 0.02);
    const { along } = against(angle, x, z);
    const { out } = against(angle, x, z);
    s.plate(angle, Array.from({ length: 6 }, (_, k) => [along + Math.cos((k * Math.PI) / 3) * 0.05, y + Math.sin((k * Math.PI) / 3) * 0.05] as const), out - 0.04, out + 0.03, M.bronze);
  }
}

/** The floor with its three stairwells, and the balcony around it. */
function ground(s: Solids) {
  s.prism(ANGLES.map((angle) => at(angle, STAIR_IN, halfSide(STAIR_IN))), -SLAB, 0, M.floor);
  for (const angle of ANGLES) {
    if (isDoor(angle)) s.prism(band(angle, STAIR_IN, WALL_IN), -SLAB, 0, M.floor);
    else {
      // The floor stops at the well where stairs arrive from below.
      s.prism(band(angle, STAIR_IN, WALL_IN, -Infinity, legToWall(LANDING_TO)), -SLAB, 0, M.floor);
      s.prism(band(angle, STAIR_IN, WALL_IN, legToWall(STAIR_END)), -SLAB, 0, M.floor);
    }
    s.prism(band(angle, WALL_IN, BALCONY), -SLAB, 0, M.floor, { aligned: true });
  }
}

const RAIL_LINE = BALCONY - 0.06;
const wholeSide = (s: Solids, angle: number) => {
  railing(s, at(angle, RAIL_LINE, -halfSide(RAIL_LINE)), at(angle, RAIL_LINE, halfSide(RAIL_LINE)));
  eave(s, angle, 0);
};

/** Bridged rooms: a gap in the railing and the eave at each doorway. */
export function bridgedParts(level: Level): Solids {
  const s = new Solids(level);
  ground(s);
  for (const angle of WALL_ANGLES) wholeSide(s, angle);
  for (const angle of DOOR_ANGLES) {
    for (const side of [-1, 1]) railing(s, at(angle, RAIL_LINE, side * DOOR_HALF), at(angle, RAIL_LINE, side * halfSide(RAIL_LINE)));
    eave(s, angle, DOOR_HALF + 0.12);
  }
  return s;
}

/** Isolated rooms: an unbroken railing, and the desk with its computer. */
export function isolatedParts(level: Level): Solids {
  const s = new Solids(level, true);
  ground(s);
  for (const angle of ANGLES) wholeSide(s, angle);
  if (level > 0) return s;
  const box = (x: number, z: number, w: number, d: number, low: number, high: number, material: Material) =>
    s.prism([[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]], low, high, material);
  const { halfWidth: w, halfDepth: d, height, top, leg, inset } = DESK;
  box(0, 0, w, d, height - top, height, M.walnut);
  for (const side of [-1, 1]) box(side * (w - leg / 2), 0, leg / 2, d - inset, 0, height - top, M.walnut);
  const { halfWidth: cw, halfDepth: cd, bottom, top: ct } = COMPUTER;
  box(0, 0, cw, cd, bottom, bottom + 0.035, M.casing);
  box(0, -0.02, cw - 0.025, cd - 0.035, bottom + 0.045, ct, M.casing);
  box(0, 0, cw - 0.06, cd - 0.05, bottom + 0.03, bottom + 0.05, M.bronze);
  // A raised rim around the screen.
  const front = cd - 0.055;
  const [x, low, high] = [cw - 0.055, bottom + 0.095, ct - 0.035];
  for (const side of [-1, 1]) box(side * (x + 0.012), front + 0.01, 0.014, 0.01, low - 0.02, high + 0.02, M.casing);
  for (const y of [low - 0.02, high]) box(0, front + 0.01, x, 0.01, y, y + 0.02, M.casing);
  s.face([[-x, low, front + 0.002], [x, low, front + 0.002], [x, high, front + 0.002], [-x, high, front + 0.002]], [0, 0, 1], M.screen, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const { halfWidth: kw, from, to, height: kh } = KEYS;
  box(0, (from + to) / 2, kw, (to - from) / 2, height, height + kh * 0.6, M.casing);
  for (let row = 0; row < 3; row++) box(0, from + 0.03 + row * 0.04, kw - 0.02, 0.016, height + kh * 0.6, height + kh, M.casing);
  return s;
}

/** All three bridges of a "+" room. Every bridge has exactly one "+" end, so none is drawn twice. */
export function bridges(level: Level): Solids {
  const s = new Solids(level);
  const far = SPACING - BALCONY;
  const edge = DOOR_HALF + 0.1;
  for (const angle of DOOR_ANGLES) {
    s.prism([at(angle, BALCONY, -edge), at(angle, BALCONY, edge), at(angle, far, edge), at(angle, far, -edge)], -0.2, 0, M.floor, { aligned: true });
    for (const side of [-1, 1]) {
      railing(s, at(angle, RAIL_LINE, side * DOOR_HALF), at(angle, far + 0.06, side * DOOR_HALF));
      s.bar(at(angle, BALCONY - 0.05, side * edge), -0.2, at(angle, far + 0.05, side * edge), -0.2, 0.12, 0.34, M.walnut);
    }
    if (level > 0) continue;
    for (let out = BALCONY + 0.5; out < far; out += 1.18) s.bar(at(angle, out, -edge), -0.26, at(angle, out, edge), -0.26, 0.14, 0.12, M.walnut);
  }
  return s;
}

/** In the order their light is saved. */
export const PARTS = [
  { build: roomShell, isolated: false },
  { build: bridgedParts, isolated: false },
  { build: isolatedParts, isolated: true },
  { build: bridges, isolated: false },
] as const;
export const LEVELS = [0, 1, 2] as const;

/** All 672 books of a room, each corner tagged with its book so the shader can pick its cloth. */
export function roomBooks() {
  const positions: number[] = [];
  const normals: number[] = [];
  const slots: number[] = [];
  const lights: number[] = [];
  /** Place across the spine from -1 to 1, and how much light reaches this corner. */
  const spines: number[] = [];
  const index: number[] = [];
  for (let slot = 0; slot < BOOKS_PER_ROOM; slot++) {
    const { angle, along, bottom } = bookPlace(slot);
    const half = BOOK.width / 2 - 0.0015;
    const [back, front] = [BOOK.face - BOOK.depth, BOOK.face];
    const top = bottom + BOOK.height;
    const [nx, nz] = at(angle, 1, 0);
    const [tx, tz] = at(angle, 0, 1);
    // Outward, along, height, then place on the spine and shade. The shelf above darkens each top edge.
    const faces: { n: readonly [number, number, number]; corners: [number, number, number, number, number][] }[] = [
      { n: [nx, 0, nz], corners: [[front, -half, bottom, -1, 0.95], [front, half, bottom, 1, 0.95], [front, half, top, 1, 0.7], [front, -half, top, -1, 0.7]] },
      { n: [0, 1, 0], corners: [[front, -half, top, 0, 0.5], [front, half, top, 0, 0.5], [back, half, top, 0, 0.12], [back, -half, top, 0, 0.12]] },
      ...[-1, 1].map((side) => ({
        n: [tx * side, 0, tz * side] as const,
        corners: ([[front, bottom, 0.5], [back, bottom, 0.1], [back, top, 0.1], [front, top, 0.4]] as const).map(([out, y, shade]) => [out, side * half, y, 0, shade]) as [number, number, number, number, number][],
      })),
    ];
    for (const { n, corners } of faces) {
      const base = positions.length / 3;
      for (const [out, offset, y, across, shade] of corners) {
        const [x, z] = at(angle, out, along + offset);
        positions.push(x, y, z);
        normals.push(...n);
        slots.push(slot);
        spines.push(across, shade);
        lights.push(...lightOnShelf(along + offset, y));
      }
      const p = (i: number, k: number) => positions[(base + i) * 3 + k]! - positions[base * 3 + k]!;
      const facing = (p(1, 1) * p(2, 2) - p(1, 2) * p(2, 1)) * n[0] + (p(1, 2) * p(2, 0) - p(1, 0) * p(2, 2)) * n[1] + (p(1, 0) * p(2, 1) - p(1, 1) * p(2, 0)) * n[2];
      index.push(...(facing > 0 ? [base, base + 1, base + 2, base, base + 2, base + 3] : [base, base + 2, base + 1, base, base + 3, base + 2]));
    }
  }
  return { positions, normals, slots, lights, spines, index };
}

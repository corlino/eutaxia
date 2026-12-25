/**
 * Works out the light of one room and saves it as light.png and corners.bin. Every room is the
 * same, so this lights the whole library. Run it again after changing any shape:
 *   npm run light
 * Red is light from the amber lanterns, green from the room lantern, and blue how open a place is.
 */
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { crc32, deflateSync } from 'node:zlib';
import { ATLAS, BRIGHTEST, TILES, type TileName } from '../world/lightmap.ts';
import { BOUNCE, M, type Material } from '../world/materials.ts';
import { bridges, bridgedParts, isolatedParts, LEVELS, PARTS, roomShell } from '../world/parts.ts';
import { at, BALCONY, CASE, CEILING, CORE, DESK, DOOR_ANGLES, LANTERN, SPACING, STOREY, WALL_IN, WALL_OUT } from '../world/plan.ts';
import { Solids } from '../world/solids.ts';
import { shapeMark } from './mark.ts';
import { Rays } from './rays.ts';

/** Keeps the stone beside a lamp from burning out. */
const SOFT = 0.18;
const AMBER = 1;
const OLIVE = 4;
/** Part of the light that has bounced more than once. */
const MORE_BOUNCES = 1.7;
const quality = Number(process.env.QUALITY ?? 1);

interface Scene {
  rays: Rays;
  normals: Float64Array;
  bounce: Float64Array;
}
/** Lamps do not block light, or they would sit in their own shadow. */
const LAMPS = new Set<Material>([M.amber, M.olive, M.cane]);

function makeScene(isolated: boolean): Scene {
  const triangles: number[] = [];
  const normals: number[] = [];
  const bounce: number[] = [];
  const add = (s: Solids, sign: number, lift: number) => {
    for (let i = 0; i < s.index.length; i += 3) {
      const material = s.materials[s.index[i]!]! as Material;
      if (LAMPS.has(material)) continue;
      const corners = [0, 1, 2].map((k) => s.positions.slice(s.index[i + k]! * 3, s.index[i + k]! * 3 + 3));
      // Lantern frames would throw spokes of shadow over everything.
      if (material === M.bronze && corners.every(([x, y, z]) => [0, 60, 120, 180, 240, 300].some((angle) => [-1, 1].some((side) => {
        const [lx, lz] = at(angle, LANTERN.out, side * LANTERN.along);
        return Math.hypot(x! - lx, z! - lz) < 0.25 && y! > LANTERN.low - 0.1;
      })))) continue;
      for (const [x, y, z] of corners) triangles.push(x! * sign, y! + lift, z! * sign);
      const n = s.index[i]! * 3;
      normals.push(s.normals[n]! * sign, s.normals[n + 1]!, s.normals[n + 2]! * sign);
      bounce.push(BOUNCE[material]);
    }
  };
  const books = new Solids(1);
  for (const angle of [60, 180, 300]) books.plate(angle, [[-CASE.half, CASE.bottom], [CASE.half, CASE.bottom], [CASE.half, CASE.top], [-CASE.half, CASE.top]], WALL_OUT - CASE.depth, WALL_OUT - 0.016, M.shelves);
  add(roomShell(0), 1, 0);
  add(books, 1, 0);
  add(isolated ? isolatedParts(0) : bridgedParts(0), 1, 0);
  if (!isolated) add(bridges(0), 1, 0);
  for (const floor of [-1, 1]) for (const s of [roomShell(1), bridgedParts(1)]) add(s, -1, floor * STOREY);
  return { rays: new Rays(Float64Array.from(triangles)), normals: Float64Array.from(normals), bounce: Float64Array.from(bounce) };
}

interface Lamp {
  x: number;
  y: number;
  z: number;
  /** Half the height of the glowing part, and its width. */
  tall: number;
  wide: number;
  strength: number;
  channel: 0 | 1;
}
const lamps: Lamp[] = [-1, 0, 1].flatMap((floor) => [
  { x: 0, y: (CORE.low + CORE.high) / 2 + floor * STOREY, z: 0, tall: (CORE.high - CORE.low) / 2, wide: CORE.radius, strength: OLIVE, channel: 1 as const },
  ...[0, 60, 120, 180, 240, 300].flatMap((angle) => [-1, 1].map((side) => {
    const [x, z] = at(angle, LANTERN.out, side * LANTERN.along);
    return { x, y: (LANTERN.low + LANTERN.high) / 2 + floor * STOREY, z, tall: 0.2, wide: 0.08, strength: AMBER, channel: 0 as const };
  })),
]);

/** Light straight from each kind of lamp, then how open the place is, then light that bounced. */
type Light = [amber: number, olive: number, open: number, amberBounced: number, oliveBounced: number];
const PER_DOT = 5;

function lightAt(scene: Scene, px: number, py: number, pz: number, nx: number, ny: number, nz: number, seed: number, samples: number): { light: Light; buried: boolean } {
  let state = (Math.imul(seed + 1, 2654435761) ^ 0x5bd1e995) >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const { rays } = scene;
  const light: Light = [0, 0, 0, 0, 0];
  /** Light reaching a point straight from one random place on a lamp. */
  const from = (lamp: Lamp, x: number, y: number, z: number, ax: number, ay: number, az: number, height = random()) => {
    const turn = random() * Math.PI * 2;
    const dx = lamp.x + Math.cos(turn) * lamp.wide - x;
    const dy = lamp.y + (height * 2 - 1) * lamp.tall - y;
    const dz = lamp.z + Math.sin(turn) * lamp.wide - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const d = Math.sqrt(d2);
    const cos = (dx * ax + dy * ay + dz * az) / d;
    if (cos <= 0 || rays.hit(x, y, z, dx / d, dy / d, dz / d, d, true) < d) return 0;
    return (lamp.strength * cos) / (d2 + SOFT);
  };
  const reach = (lamp: Lamp, x: number, y: number, z: number) => lamp.strength / ((lamp.x - x) ** 2 + (lamp.y - y) ** 2 + (lamp.z - z) ** 2);
  for (const lamp of lamps) {
    const most = reach(lamp, px, py, pz);
    if (most < 0.006) continue;
    const tries = Math.ceil((most > 0.1 ? 12 : 4) * quality);
    let sum = 0;
    for (let i = 0; i < tries; i++) sum += from(lamp, px, py, pz, nx, ny, nz, (i + random()) / tries);
    light[lamp.channel] += sum / tries;
  }
  // Two directions square to the normal.
  const [hx, hy] = Math.abs(nx) > 0.5 ? [0, 1] : [1, 0];
  let [ux, uy, uz] = [hy * nz, -hx * nz, hx * ny - hy * nx];
  const size = Math.hypot(ux, uy, uz);
  [ux, uy, uz] = [ux / size, uy / size, uz / size];
  const [vx, vy, vz] = [ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux];
  let buried = 0;
  const near: Lamp[] = [];
  const weights: number[] = [];
  for (let i = 0; i < samples; i++) {
    const r = Math.sqrt((i + random()) / samples);
    const turn = (i * 0.61803398875 + random() * 0.1) * Math.PI * 2;
    const [a, b, c] = [r * Math.cos(turn), r * Math.sin(turn), Math.sqrt(1 - r * r)];
    const dx = ux * a + vx * b + nx * c, dy = uy * a + vy * b + ny * c, dz = uz * a + vz * b + nz * c;
    const t = rays.hit(px, py, pz, dx, dy, dz, 40, false);
    if (t === Infinity) {
      light[2] += 1 / samples;
      continue;
    }
    const f = rays.found;
    const [ax, ay, az] = [scene.normals[f * 3]!, scene.normals[f * 3 + 1]!, scene.normals[f * 3 + 2]!];
    if (ax * dx + ay * dy + az * dz > 0) {
      if (t < 0.6) buried++;
      continue;
    }
    light[2] += Math.min(1, t / 2.5) / samples;
    const [x, y, z] = [px + dx * t + ax * 0.002, py + dy * t + ay * 0.002, pz + dz * t + az * 0.002];
    near.length = weights.length = 0;
    let total = 0;
    for (const lamp of lamps) {
      const w = reach(lamp, x, y, z);
      if (w < 0.01 || (lamp.x - x) * ax + (lamp.y - y) * ay + (lamp.z - z) * az <= 0) continue;
      near.push(lamp);
      weights.push(w);
      total += w;
    }
    if (!total) continue;
    let pick = random() * total;
    let k = 0;
    while (k < near.length - 1 && (pick -= weights[k]!) > 0) k++;
    const sent = (from(near[k]!, x, y, z, ax, ay, az) * total) / weights[k]!;
    light[(3 + near[k]!.channel) as 3 | 4] += (Math.min(sent, 6) * scene.bounce[f]! * MORE_BOUNCES) / samples;
  }
  return { light, buried: buried > samples * 0.3 };
}

/** Bridges look the same from both ends, so the far half is lit like the near half. */
function nearHalf(x: number, z: number, nx: number, nz: number) {
  for (const angle of DOOR_ANGLES) {
    const [ox, oz] = at(angle, 1, 0);
    if (x * ox + z * oz > SPACING / 2 && Math.abs(x * oz - z * ox) < 2) return [ox * SPACING - x, oz * SPACING - z, -nx, -nz] as const;
  }
  return [x, z, nx, nz] as const;
}

const LIFT = 0.006;
/** The point and direction one dot of the picture stands for. */
function dotPlace(name: TileName, i: number, j: number) {
  const t = TILES[name];
  const u = t.u[0] + (i / (t.w - 1)) * (t.u[1] - t.u[0]);
  const v = t.v[0] + (j / (t.h - 1)) * (t.v[1] - t.v[0]);
  const y = Math.min(CEILING - 0.01, Math.max(0.01, v));
  const wall = (angle: number, out: number, side: number) => {
    const [x, z] = at(angle, out, u);
    const [nx, nz] = at(angle, side, 0);
    return [x, y, z, nx, 0, nz];
  };
  if (name === 'bridged' || name === 'isolated') return [u, LIFT, v, 0, 1, 0];
  if (name === 'ceiling') return [u, CEILING - LIFT, v, 0, -1, 0];
  if (name === 'desk') return [u, DESK.height + LIFT, v, 0, 1, 0];
  if (name === 'innerDoor') return wall(0, WALL_IN - LIFT, -1);
  if (name === 'innerFull') return wall(60, WALL_IN - LIFT, -1);
  if (name === 'outerDoor') return wall(0, WALL_OUT + LIFT, 1);
  if (name === 'outerFull') return wall(60, WALL_OUT + LIFT, 1);
  const [x, z] = at(0, Math.max(BALCONY, u), v);
  const [bx, bz] = nearHalf(x, z, 0, 0);
  return [bx, LIFT, bz, 0, 1, 0];
}

const shapes = () => PARTS.flatMap(({ build }) => LEVELS.map((level) => build(level)));

function work(part: number, parts: number) {
  const scenes = [makeScene(false), makeScene(true)] as const;
  const dots = new Float32Array(ATLAS * ATLAS * PER_DOT).fill(NaN);
  const names = Object.keys(TILES) as TileName[];
  for (const name of names) {
    const t = TILES[name];
    const scene = scenes[name === 'isolated' || name === 'desk' ? 1 : 0];
    for (let j = 0; j < t.h; j++) {
      if ((j + t.y) % parts !== part) continue;
      for (let i = 0; i < t.w; i++) {
        const [x, y, z, nx, ny, nz] = dotPlace(name, i, j) as [number, number, number, number, number, number];
        if (t.w === 512 && Math.hypot(x, z) > 7.58) continue;
        const at = (t.y + j) * ATLAS + t.x + i;
        const { light, buried } = lightAt(scene, x, y, z, nx, ny, nz, at, Math.ceil(56 * quality));
        if (!buried) dots.set(light, at * PER_DOT);
      }
    }
  }
  const corners: Float32Array[] = [];
  let seed = ATLAS * ATLAS;
  shapes().forEach((s, index) => {
    const out = new Float32Array(s.corners * PER_DOT);
    const scene = scenes[PARTS[Math.floor(index / LEVELS.length)]!.isolated ? 1 : 0];
    // Each point is moved a little toward the middle of its own face, off any edge it shares.
    const middles = new Map<number, { x: number; y: number; z: number; n: number }>();
    for (let i = 0; i < s.index.length; i += 3) for (const a of [0, 1, 2]) for (const b of [0, 1, 2]) {
      if (a === b) continue;
      const sum = middles.get(s.index[i + a]!) ?? { x: 0, y: 0, z: 0, n: 0 };
      const o = s.index[i + b]! * 3;
      sum.x += s.positions[o]!;
      sum.y += s.positions[o + 1]!;
      sum.z += s.positions[o + 2]!;
      sum.n++;
      middles.set(s.index[i + a]!, sum);
    }
    for (let i = 0; i < s.corners; i++) {
      seed++;
      if (s.lights[i * 2]! >= 0 || seed % parts !== part) continue;
      const material = s.materials[i]!;
      if (material === M.amber || material === M.olive) continue;
      const mid = middles.get(i)!;
      const p = [0, 1, 2].map((k) => s.positions[i * 3 + k]!);
      const n = [0, 1, 2].map((k) => s.normals[i * 3 + k]!);
      const toward = [mid.x / mid.n - p[0]!, mid.y / mid.n - p[1]!, mid.z / mid.n - p[2]!];
      const pull = Math.min(0.3, 0.05 / Math.max(1e-6, Math.hypot(...toward)));
      // Simple shapes can lie inside the detailed ones that cast the shadows, so step out until clear.
      for (const lift of [0.012, 0.05, 0.1, 0.18]) {
        const place = p.map((v, k) => v + toward[k]! * pull + n[k]! * lift);
        const [x, z, nx, nz] = index >= 9 ? nearHalf(place[0]!, place[2]!, n[0]!, n[2]!) : [place[0]!, place[2]!, n[0]!, n[2]!];
        const { light, buried } = lightAt(scene, x, place[1]!, z, nx, n[1]!, nz, seed, Math.ceil(96 * quality));
        out.set(light, i * PER_DOT);
        if (!buried) break;
      }
    }
    corners.push(out);
  });
  parentPort!.postMessage({ dots, corners });
}

/** Fills dots nobody can see from their neighbours, so edges do not pick up black. */
function spread(dots: Float32Array) {
  for (const t of Object.values(TILES)) for (let pass = 0; pass < 24; pass++) {
    const fresh: [number, number[]][] = [];
    for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) {
      const at = (t.y + j) * ATLAS + t.x + i;
      if (!Number.isNaN(dots[at * PER_DOT]!)) continue;
      const sum: number[] = new Array(PER_DOT).fill(0);
      let n = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (i + di < 0 || i + di >= t.w || j + dj < 0 || j + dj >= t.h) continue;
        const o = at + dj * ATLAS + di;
        if (Number.isNaN(dots[o * PER_DOT]!)) continue;
        for (let k = 0; k < PER_DOT; k++) sum[k]! += dots[o * PER_DOT + k]!;
        n++;
      }
      if (n) fresh.push([at, sum.map((v) => v / n)]);
    }
    for (const [at, value] of fresh) dots.set(value, at * PER_DOT);
  }
}

/**
 * Softens the grain left by random sampling. Bounced light has no hard edges, so it is blurred
 * widely; light straight from a lamp only where its neighbours nearly agree.
 */
function smooth(dots: Float32Array): Float32Array {
  const out = dots.slice();
  /** Average of the dots right around one, which is steadier than the dot itself. */
  const around = (t: (typeof TILES)[TileName], i: number, j: number, k: number) => {
    let [sum, count] = [0, 0];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (i + di < 0 || i + di >= t.w || j + dj < 0 || j + dj >= t.h) continue;
      const v = dots[((t.y + j + dj) * ATLAS + t.x + i + di) * PER_DOT + k]!;
      if (!Number.isNaN(v)) [sum, count] = [sum + v, count + 1];
    }
    return count ? sum / count : NaN;
  };
  for (const t of Object.values(TILES)) for (let k = 0; k < PER_DOT; k++) {
    const wide = k >= 2;
    const radius = wide ? 7 : 2;
    const spreadOut = wide ? 24 : 4;
    const steady = wide ? null : Float32Array.from({ length: t.w * t.h }, (_, n) => around(t, n % t.w, Math.floor(n / t.w), k));
    for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) {
      const at = (t.y + j) * ATLAS + t.x + i;
      const here = dots[at * PER_DOT + k]!;
      if (Number.isNaN(here)) continue;
      let [sum, weight] = [0, 0];
      for (let dj = -radius; dj <= radius; dj++) for (let di = -radius; di <= radius; di++) {
        if (i + di < 0 || i + di >= t.w || j + dj < 0 || j + dj >= t.h) continue;
        const there = dots[(at + dj * ATLAS + di) * PER_DOT + k]!;
        if (Number.isNaN(there)) continue;
        const mine = steady?.[j * t.w + i] ?? 0;
        const apart = steady ? ((steady[(j + dj) * t.w + i + di]! - mine) / (0.03 + mine * 0.3)) ** 2 : 0;
        const w = Math.exp(-(di * di + dj * dj) / spreadOut - apart);
        sum += there * w;
        weight += w;
      }
      out[at * PER_DOT + k] = sum / weight;
    }
  }
  return out;
}

const byte = (value: number, most: number) => (Number.isNaN(value) ? 0 : Math.round(Math.sqrt(Math.min(1, Math.max(0, value) / most)) * 255));
const packed = (values: Float32Array) => {
  const out = new Uint8Array((values.length / PER_DOT) * 3);
  for (let i = 0; i < out.length / 3; i++) {
    const [amber, olive, open, amberBounced, oliveBounced] = values.subarray(i * PER_DOT, (i + 1) * PER_DOT) as unknown as Light;
    out.set([byte(amber + amberBounced, BRIGHTEST), byte(olive + oliveBounced, BRIGHTEST), byte(open, 1)], i * 3);
  }
  return out;
};

function png(rgb: Uint8Array, size: number) {
  const rows = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    rows[row] = 1; // each byte is saved as the change from the dot to its left
    for (let x = 0; x < size * 3; x++) rows[row + 1 + x] = rgb[y * size * 3 + x]! - (x < 3 ? 0 : rgb[y * size * 3 + x - 3]!);
  }
  const chunk = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

if (isMainThread) {
  const started = performance.now();
  const parts = Math.max(1, cpus().length);
  const done = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise<{ dots: Float32Array; corners: Float32Array[] }>((resolve, reject) => {
    new Worker(new URL(import.meta.url), { workerData: { part, parts } }).once('message', resolve).once('error', reject);
  })));
  const dots = new Float32Array(ATLAS * ATLAS * PER_DOT).fill(NaN);
  for (const { dots: some } of done) for (let i = 0; i < dots.length; i++) if (!Number.isNaN(some[i]!)) dots[i] = some[i]!;
  const all = shapes();
  const corners = all.flatMap((s, index) => {
    const sum = new Float32Array(s.corners * PER_DOT);
    for (const { corners: some } of done) some[index]!.forEach((v, i) => (sum[i]! += v));
    // Corners that meet on the same flat face share one value, so no seams show between them.
    const shared = new Map<string, number[]>();
    for (let i = 0; i < s.corners; i++) {
      const key = [...s.positions.slice(i * 3, i * 3 + 3), ...s.normals.slice(i * 3, i * 3 + 3)].map((v) => Math.round(v * 500)).join();
      shared.set(key, [...(shared.get(key) ?? []), i]);
    }
    for (const group of shared.values()) for (let k = 0; k < PER_DOT; k++) {
      const mean = group.reduce((total, i) => total + sum[i * PER_DOT + k]!, 0) / group.length;
      for (const i of group) sum[i * PER_DOT + k] = mean;
    }
    return [packed(sum)];
  });
  // Smoothed first, while the walls still keep one room's light from running into the next.
  const soft = smooth(dots);
  spread(soft);
  writeFileSync(new URL('./light.png', import.meta.url), png(packed(soft), ATLAS));
  const mark = Buffer.alloc(4);
  mark.writeUInt32LE(shapeMark(all));
  writeFileSync(new URL('./corners.bin', import.meta.url), Buffer.concat([mark, ...corners]));
  console.log(`Lit in ${((performance.now() - started) / 1000).toFixed(0)} s.`);
} else {
  const { part, parts } = workerData as { part: number; parts: number };
  work(part, parts);
}

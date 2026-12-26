import { tileFor } from './lightmap.ts';
import { hasGrain, type Material } from './materials.ts';
import { at, type Point } from './plan.ts';

export type Vec = readonly [number, number, number];
type Flat = readonly [number, number];
/** 0 is close by, 1 further off, 2 the distance. */
export type Level = 0 | 1 | 2;

const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Longest side of a face that keeps its light at its corners, so lamplight falls off smoothly. */
const FINEST = 0.8;

/** Collects shapes into one list of triangles, with a material and a place in the light picture. */
export class Solids {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  /** Metres across each face, which place the stone joints and the wood grain. */
  readonly uvs: number[] = [];
  readonly materials: number[] = [];
  /** Place in the light picture, or -1 where the light is kept at the corner itself. */
  readonly lights: number[] = [];
  readonly index: number[] = [];

  readonly level: Level;
  readonly isolated: boolean;

  constructor(level: Level = 0, isolated = false) {
    this.level = level;
    this.isolated = isolated;
  }

  get corners() {
    return this.positions.length / 3;
  }

  /** A flat face with three or four corners, listed round its edge in either direction. */
  face(points: readonly Vec[], normal: Vec, material: Material, uvs: readonly Flat[]) {
    const tile = tileFor(normal, points, this.isolated);
    const [a, b, c, d] = points as [Vec, Vec, Vec, Vec?];
    const turned = dot(cross(minus(b, a), minus(c, a)), normal) < 0;
    if (tile || !d || this.level > 0) return this.emit(points, normal, material, uvs, tile, turned);
    const long = (p: Vec, q: Vec, r: Vec, s: Vec) => Math.max(1, Math.ceil(Math.max(Math.hypot(...minus(p, q)), Math.hypot(...minus(r, s))) / FINEST - 0.01));
    const across = long(a, b, d, c);
    const down = long(a, d, b, c);
    const place = (i: number, j: number) => {
      const [s, t] = [i / across, j / down];
      const blend = (k: number, from: readonly (readonly number[])[]) => mix(mix(from[0]![k]!, from[1]![k]!, s), mix(from[3]![k]!, from[2]![k]!, s), t);
      return { p: [blend(0, points), blend(1, points), blend(2, points)] as Vec, uv: [blend(0, uvs), blend(1, uvs)] as Flat };
    };
    for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) {
      const corners = [place(i, j), place(i + 1, j), place(i + 1, j + 1), place(i, j + 1)];
      this.emit(corners.map(({ p }) => p), normal, material, corners.map(({ uv }) => uv), null, turned);
    }
  }

  private emit(points: readonly Vec[], normal: Vec, material: Material, uvs: readonly Flat[], tile: ReturnType<typeof tileFor>, turned: boolean) {
    const base = this.corners;
    points.forEach((p, i) => {
      this.positions.push(...p);
      this.normals.push(...normal);
      this.uvs.push(...uvs[i]!);
      this.materials.push(material);
      this.lights.push(...(tile ? tile(p) : [-1, -1]));
    });
    for (let i = 1; i < points.length - 1; i++) this.index.push(base, base + (turned ? i + 1 : i), base + (turned ? i : i + 1));
  }

  /** A convex outline seen from above, raised between two heights. `ends` picks the flat faces to include, and lays paving square to the longest side if `aligned`. */
  prism(shape: readonly Point[], low: number, high: number, material: Material, ends: { top?: boolean; bottom?: boolean; aligned?: boolean } = {}) {
    const { top = true, bottom = true, aligned = false } = ends;
    // Blocks cut off at a corner can have two corners in one place, which would leave no way to tell which side is out.
    const outline = shape.filter(([x, z], i) => {
      const [nx, nz] = shape[(i + 1) % shape.length]!;
      return Math.hypot(nx - x, nz - z) > 1e-6;
    });
    if (outline.length < 3) return;
    let area = 0;
    let longest = 0;
    let run: Flat = [1, 0];
    outline.forEach(([x, z], i) => {
      const [nx, nz] = outline[(i + 1) % outline.length]!;
      area += x * nz - nx * z;
      const length = Math.hypot(nx - x, nz - z);
      if (length > longest) [longest, run] = [length, [(nx - x) / length, (nz - z) / length]];
    });
    const wind = Math.sign(area);
    const grain = hasGrain(material);
    outline.forEach(([x, z], i) => {
      const [nx, nz] = outline[(i + 1) % outline.length]!;
      const length = Math.hypot(nx - x, nz - z);
      if (length < 1e-6) return;
      const n: Vec = [(wind * (nz - z)) / length, 0, (-wind * (nx - x)) / length];
      const along = (px: number, pz: number) => n[0] * pz - n[2] * px;
      const upright = grain && high - low > length;
      const uv = (px: number, pz: number, y: number): Flat => (upright ? [y, along(px, pz)] : [along(px, pz), y]);
      this.face([[x, low, z], [nx, low, nz], [nx, high, nz], [x, high, z]], n, material, [uv(x, z, low), uv(nx, nz, low), uv(nx, nz, high), uv(x, z, high)]);
    });
    const flat = (px: number, pz: number): Flat => (grain || aligned ? [px * run[0] + pz * run[1], pz * run[0] - px * run[1]] : [px, pz]);
    for (const [wanted, y, up] of [[top, high, 1], [bottom, low, -1]] as const) {
      if (!wanted) continue;
      if (outline.length === 4) this.face(outline.map(([x, z]) => [x, y, z]), [0, up, 0], material, outline.map(([x, z]) => flat(x, z)));
      else for (let i = 1; i < outline.length - 1; i++) {
        const three = [outline[0]!, outline[i]!, outline[i + 1]!];
        this.face(three.map(([x, z]) => [x, y, z]), [0, up, 0], material, three.map(([x, z]) => flat(x, z)));
      }
    }
  }

  /** A convex outline drawn on a wall, as distance along and height, standing out between two depths. */
  plate(angle: number, outline: readonly Flat[], back: number, front: number, material: Material) {
    const place = ([along, y]: Flat, out: number): Vec => {
      const [x, z] = at(angle, out, along);
      return [x, y, z];
    };
    const [nx, nz] = at(angle, 1, 0);
    const [tx, tz] = at(angle, 0, 1);
    const xs = outline.map(([along]) => along);
    const ys = outline.map(([, y]) => y);
    const upright = hasGrain(material) && Math.max(...ys) - Math.min(...ys) > Math.max(...xs) - Math.min(...xs);
    const uv = ([along, y]: Flat): Flat => (upright ? [y, along] : [along, y]);
    if (outline.length === 4) this.face(outline.map((p) => place(p, front)), [nx, 0, nz], material, outline.map(uv));
    else for (let i = 1; i < outline.length - 1; i++) {
      const three = [outline[0]!, outline[i]!, outline[i + 1]!];
      this.face(three.map((p) => place(p, front)), [nx, 0, nz], material, three.map(uv));
    }
    if (this.level === 2) return;
    let area = 0;
    outline.forEach(([a, y], i) => {
      const [b, z] = outline[(i + 1) % outline.length]!;
      area += a * z - b * y;
    });
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length]!;
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (length < 1e-6) return;
      const side = (Math.sign(area) * (q[1] - p[1])) / length;
      const up = (-Math.sign(area) * (q[0] - p[0])) / length;
      this.face([place(p, back), place(q, back), place(q, front), place(p, front)], [tx * side, up, tz * side], material, [[0, back], [length, back], [length, front], [0, front]]);
    });
  }

  /** A straight bar between two points, upright in cross-section. Slopes are allowed. */
  bar([ax, az]: Point, ay: number, [bx, bz]: Point, by: number, width: number, height: number, material: Material, ends = false) {
    const length = Math.hypot(bx - ax, bz - az);
    const sx = (-(bz - az) / length) * (width / 2);
    const sz = ((bx - ax) / length) * (width / 2);
    const h = height / 2;
    const corner = (end: 0 | 1, side: number, up: number): Vec =>
      end === 0 ? [ax + sx * side, ay + h * up, az + sz * side] : [bx + sx * side, by + h * up, bz + sz * side];
    const run = Math.hypot(length, by - ay);
    const quad = (p: Vec, q: Vec, r: Vec, s: Vec, n: Vec, wide: number, from: number) => this.face([p, q, r, s], n, material, [[0, from], [run, from], [run, from + wide], [0, from + wide]]);
    const flat = 2 / width;
    const [rise, level] = [(ay - by) / run, length / run];
    const ux = (bx - ax) / length;
    const uz = (bz - az) / length;
    quad(corner(0, 1, -1), corner(1, 1, -1), corner(1, 1, 1), corner(0, 1, 1), [sx * flat, 0, sz * flat], height, 0);
    quad(corner(0, -1, -1), corner(1, -1, -1), corner(1, -1, 1), corner(0, -1, 1), [-sx * flat, 0, -sz * flat], height, width);
    quad(corner(0, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(0, 1, 1), [ux * rise, level, uz * rise], width, height);
    quad(corner(0, -1, -1), corner(1, -1, -1), corner(1, 1, -1), corner(0, 1, -1), [-ux * rise, -level, -uz * rise], width, height * 2);
    if (!ends) return;
    for (const end of [0, 1] as const) {
      const out = end ? 1 : -1;
      this.face([corner(end, -1, -1), corner(end, 1, -1), corner(end, 1, 1), corner(end, -1, 1)], [ux * out, 0, uz * out], material, [[0, 0], [0, width], [height, width], [height, 0]]);
    }
  }

  /** A flat-sided drum that can narrow toward the top. `ends` as for a prism. */
  drum(x: number, z: number, sides: number, lowRadius: number, highRadius: number, low: number, high: number, material: Material, ends: { top?: boolean; bottom?: boolean } = {}) {
    const point = (i: number, radius: number): Point => {
      const turn = ((i + 0.5) / sides) * Math.PI * 2;
      return [x + Math.cos(turn) * radius, z + Math.sin(turn) * radius];
    };
    if (lowRadius === highRadius) return this.prism(Array.from({ length: sides }, (_, i) => point(i, lowRadius)), low, high, material, ends);
    for (let i = 0; i < sides; i++) {
      const [a, b, c, d] = [point(i, lowRadius), point(i + 1, lowRadius), point(i + 1, highRadius), point(i, highRadius)];
      const corners: Vec[] = [[a[0], low, a[1]], [b[0], low, b[1]], [c[0], high, c[1]], [d[0], high, d[1]]];
      const n = cross(minus(corners[1]!, corners[0]!), minus(corners[3]!, corners[0]!));
      const size = Math.hypot(...n) * (n[0] * (a[0] + b[0] - 2 * x) + n[2] * (a[1] + b[1] - 2 * z) < 0 ? -1 : 1);
      this.face(corners, [n[0] / size, n[1] / size, n[2] / size], material, [[0, low], [0.1, low], [0.1, high], [0, high]]);
    }
    for (const [wanted, radius, y, up] of [[ends.top ?? true, highRadius, high, 1], [ends.bottom ?? true, lowRadius, low, -1]] as const) {
      if (!wanted) continue;
      for (let i = 1; i < sides - 1; i++) {
        const three = [point(0, radius), point(i, radius), point(i + 1, radius)];
        this.face(three.map(([px, pz]) => [px, y, pz]), [0, up, 0], material, three);
      }
    }
  }
}

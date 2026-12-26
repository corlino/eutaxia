import { CLOTH_COLOURS, type CLOTHS } from '../engine/fingerprints.ts';

/**
 * What a book is bound in, painted behind its title and inkblot. Only for looks: nothing saved depends
 * on it, so it may change. The book's own inkblot seed picks the binding and its small differences.
 */
export const BINDINGS = ['linen', 'leather', 'sandstone', 'vellum', 'arch'] as const;
export const BINDING = { width: 720, height: 800 };
const { width: W, height: H } = BINDING;

export const bindingOf = (seed: Uint8Array) => BINDINGS[(seed[0]! * 256 + seed[1]!) % BINDINGS.length]!;

/** How far a point stands out, in pixels, and how light its material is. 1 is the plain cloth colour. */
type Surface = (x: number, y: number) => [height: number, tone: number];

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
/** Eases from 0 at `a` to 1 at `b`. */
function ease(a: number, b: number, v: number) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Every texture is built from these. `salt` makes each book's its own. */
function patterns(salt: number) {
  const at = (x: number, y: number, layer: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(layer + 1, 1597334677) ^ salt;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  /** Smooth random hills, 0 to 1. */
  const noise = (x: number, y: number, layer: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = ease(0, 1, x - i);
    const v = ease(0, 1, y - j);
    const top = at(i, j, layer) * (1 - u) + at(i + 1, j, layer) * u;
    const bottom = at(i, j + 1, layer) * (1 - u) + at(i + 1, j + 1, layer) * u;
    return top * (1 - v) + bottom * v;
  };
  /** Hills with smaller hills on them, 0 to 1. */
  const cloud = (x: number, y: number, layer: number, sizes = 4) => {
    let sum = 0;
    let part = 0.5;
    for (let n = 0; n < sizes; n++, part /= 2) {
      sum += part * noise(x, y, layer + n);
      x = x * 2.03 + 7;
      y = y * 2.03 + 3;
    }
    return sum / (1 - 0.5 ** sizes);
  };
  /** Distance to the nearest of some scattered points, and to the second nearest. */
  const scatter = (x: number, y: number, layer: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    let first = 9;
    let second = 9;
    for (let q = i - 1; q <= i + 1; q++) {
      for (let r = j - 1; r <= j + 1; r++) {
        const d = (q + at(q, r, layer) - x) ** 2 + (r + at(q, r, layer + 1) - y) ** 2; // squared: far quicker
        if (d < first) {
          second = first;
          first = d;
        } else if (d < second) second = d;
      }
    }
    return { first: Math.sqrt(first), second: Math.sqrt(second) };
  };
  return { noise, cloud, scatter };
}

const fromEdge = (x: number, y: number) => Math.min(x, W - 1 - x, y, H - 1 - y);

function surface(kind: (typeof BINDINGS)[number], salt: number): Surface {
  const { noise, cloud, scatter } = patterns(salt);

  const linen: Surface = (x, y) => {
    const thread = 5;
    const a = (x + 1.6 * noise(x / 40, y / 60, 1)) / thread;
    const b = (y + 1.6 * noise(x / 60, y / 40, 2)) / thread;
    const i = Math.floor(a);
    const j = Math.floor(b);
    const u = (a - i) * 2 - 1;
    const v = (b - j) * 2 - 1;
    const upright = (i + j) % 2 === 0; // which thread is on top here
    const [lane, along, across, run] = upright ? [i, y, u, v] : [j, x, v, u];
    const layer = upright ? 3 : 5;
    const thick = 0.75 + 0.5 * noise(along / 26, lane * 7.3, layer);
    const height = Math.sqrt(Math.max(0, 1 - (across / thick) ** 2)) * (1 - 0.45 * run * run);
    return [height * 1.5, 0.9 + 0.13 * height + 0.12 * (noise(along / 45, lane * 3.1, layer + 1) - 0.5)];
  };

  const leather: Surface = (x, y) => {
    const a = x + 9 * noise(x / 22, y / 22, 1);
    const b = y + 9 * noise(x / 22, y / 22, 2);
    const grain = scatter(a / 11, b / 11, 3);
    const raised = ease(0, 0.32, grain.second - grain.first);
    const smooth = ease(0, 0.018, Math.abs(cloud(x / 95, y / 160, 5) - 0.5)); // 0 along a crease
    const worn = ease(26, 0, fromEdge(x, y) + 26 * (cloud(x / 28, y / 28, 10) - 0.5));
    return [1.7 * raised + 1.1 * smooth + 0.4 * noise(x / 2, y / 2, 14), 0.84 + 0.12 * raised + 0.1 * smooth + 0.3 * (cloud(x / 130, y / 130, 15) - 0.5) + 0.2 * worn];
  };

  const sandstone: Surface = (x, y) => {
    const layers = cloud(x / 210 + cloud(x / 120, y / 120, 1), y / 17, 5, 3);
    const grit = noise(x / 1.7, y / 1.7, 8);
    const chisel = 0.5 + 0.5 * Math.sin((x + y) / 7.5 + 5 * cloud(x / 70, y / 70, 9));
    const rough = 5 * (cloud(x / 7, y / 7, 13, 2) - 0.5);
    // Pits gather in patches, and few are the same size.
    const size = 0.5 * ease(0.5, 0.85, noise(x / 75, y / 40, 15)) * ease(0.4, 0.8, noise(x / 19, y / 13, 19));
    const pit = size && ease(size, size * 0.45, scatter((x + rough) / 13, (y + rough) / 10, 16).first);
    return [0.9 * grit + 1.5 * chisel * noise(x / 45, y / 45, 18) - 2.8 * pit, 0.95 + 0.22 * (layers - 0.5) + 0.09 * (grit - 0.5) - 0.2 * pit];
  };

  const vellum: Surface = (x, y) => {
    const bend = 3 * noise(x / 30, y / 30, 1);
    const fibre = (noise(x / 2.2 + bend, y / 22, 2) + noise(x / 26, y / 2.4 + bend, 3)) / 2;
    const stain = cloud(x / 80, y / 80, 4, 5);
    const rim = Math.exp(-(((stain - 0.62) / 0.012) ** 2)); // stains dry darkest at their edge
    const handled = ease(80, 0, fromEdge(x, y) + 50 * (cloud(x / 45, y / 45, 9) - 0.5));
    return [
      2.4 * cloud(x / 26, y / 26, 13) + 0.7 * fibre,
      1 + 0.3 * (cloud(x / 110, y / 110, 17, 5) - 0.5) + 0.12 * (fibre - 0.5) - 0.1 * ease(0.62, 0.68, stain) - 0.08 * rim - 0.27 * handled,
    ];
  };

  /** Linen with a border and the library's round arch pressed into it, around the inkblot. */
  const arch: Surface = (x, y) => {
    const line = (inset: number) => {
      const half = W / 2 - inset;
      const spring = 170 + half;
      return Math.abs(y < spring ? Math.hypot(x - W / 2, y - spring) - half : Math.max(Math.abs(x - W / 2) - half, y - (H - inset)));
    };
    const border = Math.abs(Math.max(Math.abs(x - W / 2) - (W / 2 - 28), Math.abs(y - H / 2) - (H / 2 - 28)));
    const press = Math.max(ease(7, 3.5, line(66)), 0.8 * ease(3.4, 1.4, line(80)), ease(4.4, 2, border));
    const [height, tone] = linen(x, y);
    return [height * (1 - 0.75 * press) - 3.4 * press, tone * (1 - 0.2 * press)];
  };

  return { linen, leather, sandstone, vellum, arch }[kind];
}

/** The front cover as red, green, blue and opacity for each pixel, lit from the top left. */
export function paintBinding(seed: Uint8Array, cloth: (typeof CLOTHS)[number]): Uint8Array<ArrayBuffer> {
  const colour = [1, 3, 5].map((i) => parseInt(CLOTH_COLOURS[cloth].slice(i, i + 2), 16));
  const at = surface(bindingOf(seed), new DataView(seed.buffer, seed.byteOffset).getInt32(4));
  const out = new Uint8Array(W * H * 4);
  let above = new Float32Array(W);
  let row = new Float32Array(W);
  for (let y = 0, o = 0; y < H; y++, [above, row] = [row, above]) {
    for (let x = 0; x < W; x++) {
      const [height, tone] = at(x, y);
      row[x] = height;
      const right = x ? height - row[x - 1]! : 0;
      const down = y ? height - above[x]! : 0;
      const light = (1 + 0.28 * right + 0.42 * down) / Math.sqrt(1 + 0.25 * (right * right + down * down));
      const hinge = 1 - 0.2 * ease(9, 0, Math.abs(x - 26)) + 0.06 * ease(6, 0, Math.abs(x - 34));
      const shade = tone * hinge * (0.45 + 0.55 * clamp(light, 0, 1.7));
      // Darker places are warmer too, like age rather than shadow.
      const warm = 0.12 * (1 - Math.min(1, shade));
      out[o++] = Math.min(255, colour[0]! * shade * (1 + warm));
      out[o++] = Math.min(255, colour[1]! * shade);
      out[o++] = Math.min(255, colour[2]! * shade * (1 - 2 * warm));
      out[o++] = 255;
    }
  }
  return out;
}

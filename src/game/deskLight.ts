import type { Surface } from '../../server/shared.ts';
import { M } from '../world/materials.ts';
import { LEVELS, PARTS } from '../world/parts.ts';
import { DESK } from '../world/plan.ts';
import { DESK_SIDES, normalOf } from '../world/surfaces.ts';

/**
 * The sides of the desk keep their light at the corners of the wood, not in the shared picture,
 * so marks there borrow it from the wood underneath.
 */
interface Panel {
  u: [number, number];
  v: [number, number];
  /** Light at low u and low v, high u and low v, low u and high v, then high u and high v. */
  light: [number[], number[], number[], number[]];
}
let panels: Map<Surface, Panel[]> | undefined;

/** Called once the saved light has loaded. */
export function readDeskLight(corners: Uint8Array) {
  panels = new Map();
  let from = 0;
  for (const { build, isolated } of PARTS) for (const level of LEVELS) {
    const solids = build(level);
    if (isolated && level === 0) {
      for (const name of Object.keys(DESK_SIDES) as (keyof typeof DESK_SIDES)[]) {
        const { across, plane, at } = DESK_SIDES[name];
        const normal = normalOf(name);
        const found: Panel[] = [];
        for (let i = 0; i + 3 < solids.corners; i++) {
          const four = [i, i + 1, i + 2, i + 3];
          const p = (corner: number, k: number) => solids.positions[corner * 3 + k]!;
          const fits = four.every((c) => solids.materials[c] === M.walnut && Math.abs(p(c, plane) - at) < 1e-6 && Math.abs(p(c, across)) <= DESK.halfWidth + 1e-6 && p(c, 1) <= DESK.height + 1e-6
            && normal.every((n, k) => Math.abs(solids.normals[c * 3 + k]! - n) < 1e-6));
          if (!fits) continue;
          const us = four.map((c) => p(c, across));
          const vs = four.map((c) => p(c, 1));
          const [u, v]: [number, number][] = [[Math.min(...us), Math.max(...us)], [Math.min(...vs), Math.max(...vs)]] as [[number, number], [number, number]];
          const lit = (cu: number, cv: number) => {
            const c = four.find((_, k) => Math.abs(us[k]! - cu) < 1e-6 && Math.abs(vs[k]! - cv) < 1e-6);
            return c === undefined ? null : [0, 1, 2].map((k) => corners[(from + c) * 3 + k]! / 255);
          };
          const light = [lit(u![0], v![0]), lit(u![1], v![0]), lit(u![0], v![1]), lit(u![1], v![1])];
          // Four corners in a row that belong to two different pieces do not make a rectangle.
          if (u![0] === u![1] || v![0] === v![1] || light.includes(null)) continue;
          found.push({ u: u!, v: v!, light: light as Panel['light'] });
          i += 3;
        }
        panels.set(name, found);
      }
    }
    from += solids.corners;
  }
}

/** The sides of a desk are in deep shade, so marks there get a little extra light to be readable. */
const EXTRA = 0.07;

/** Light saved in the wood at a place on the side of the desk, brightened for marks. */
export function deskLight(surface: Surface, u: number, v: number): [number, number, number] {
  let best: Panel | undefined;
  let nearest = Infinity;
  const outside = (value: number, [low, high]: [number, number]) => Math.max(0, low - value, value - high);
  for (const panel of panels?.get(surface) ?? []) {
    const away = outside(u, panel.u) + outside(v, panel.v);
    if (away < nearest) [nearest, best] = [away, panel];
  }
  if (!best) return [0, 0, 0];
  const { light } = best;
  const share = (value: number, [low, high]: [number, number]) => Math.min(1, Math.max(0, (value - low) / (high - low)));
  const [s, t] = [share(u, best.u), share(v, best.v)];
  const [amber, olive, shade] = [0, 1, 2].map((k) => (light[0][k]! * (1 - s) + light[1][k]! * s) * (1 - t) + (light[2][k]! * (1 - s) + light[3][k]! * s) * t) as [number, number, number];
  return [amber, Math.sqrt(olive * olive + EXTRA), shade]; // saved as square roots
}

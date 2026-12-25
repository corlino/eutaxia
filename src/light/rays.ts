/** Finds what a straight line hits among many triangles. Used only to work out the light. */
export class Rays {
  private readonly bounds: Float64Array;
  /** For each node: first triangle and count, or right child and 0. The left child always comes next. */
  private readonly nodes: Int32Array;
  private readonly corners: Float64Array;
  private readonly order: Int32Array;
  /** Which triangle the last call to `hit` found. */
  found = -1;

  /** `triangles` holds nine numbers each. */
  constructor(triangles: Float64Array) {
    const count = triangles.length / 9;
    const order = Int32Array.from({ length: count }, (_, i) => i);
    const middle = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) middle[i * 3 + k] = (triangles[i * 9 + k]! + triangles[i * 9 + 3 + k]! + triangles[i * 9 + 6 + k]!) / 3;
    const bounds: number[] = [];
    const nodes: number[] = [];
    const build = (from: number, to: number) => {
      const node = nodes.length / 2;
      const low = [Infinity, Infinity, Infinity];
      const high = [-Infinity, -Infinity, -Infinity];
      const [mLow, mHigh] = [[...low], [...high]];
      for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) {
        const t = order[i]!;
        for (let c = 0; c < 3; c++) {
          const v = triangles[t * 9 + c * 3 + k]!;
          low[k] = Math.min(low[k]!, v);
          high[k] = Math.max(high[k]!, v);
        }
        mLow[k] = Math.min(mLow[k]!, middle[t * 3 + k]!);
        mHigh[k] = Math.max(mHigh[k]!, middle[t * 3 + k]!);
      }
      bounds.push(...low, ...high);
      nodes.push(from, to - from);
      if (to - from <= 4) return;
      const sizes = mHigh.map((v, k) => v - mLow[k]!);
      const axis = sizes.indexOf(Math.max(...sizes));
      order.subarray(from, to).sort((a, b) => middle[a * 3 + axis]! - middle[b * 3 + axis]!);
      const half = (from + to) >> 1;
      build(from, half);
      nodes[node * 2] = nodes.length / 2;
      nodes[node * 2 + 1] = 0;
      build(half, to);
    };
    build(0, count);
    this.order = order;
    this.bounds = Float64Array.from(bounds);
    this.nodes = Int32Array.from(nodes);
    this.corners = new Float64Array(triangles.length);
    order.forEach((t, i) => this.corners.set(triangles.subarray(t * 9, t * 9 + 9), i * 9));
  }

  private readonly stack = new Int32Array(64);

  /** Distance to the nearest hit within `far`, or Infinity. With `any`, stops at the first found. */
  hit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number, any: boolean): number {
    const { bounds, nodes, corners, stack } = this;
    const [ix, iy, iz] = [1 / dx, 1 / dy, 1 / dz];
    let best = far;
    let found = -1;
    let depth = 0;
    stack[depth++] = 0;
    while (depth) {
      const node = stack[--depth]!;
      const b = node * 6;
      const x0 = (bounds[b]! - ox) * ix;
      const x1 = (bounds[b + 3]! - ox) * ix;
      const y0 = (bounds[b + 1]! - oy) * iy;
      const y1 = (bounds[b + 4]! - oy) * iy;
      const z0 = (bounds[b + 2]! - oz) * iz;
      const z1 = (bounds[b + 5]! - oz) * iz;
      const enter = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
      const leave = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), best);
      if (!(enter <= leave)) continue;
      const count = nodes[node * 2 + 1]!;
      if (!count) {
        stack[depth++] = nodes[node * 2]!;
        stack[depth++] = node + 1;
        continue;
      }
      const from = nodes[node * 2]!;
      for (let i = from; i < from + count; i++) {
        const c = i * 9;
        const [ax, ay, az] = [corners[c]!, corners[c + 1]!, corners[c + 2]!];
        const ux = corners[c + 3]! - ax, uy = corners[c + 4]! - ay, uz = corners[c + 5]! - az;
        const vx = corners[c + 6]! - ax, vy = corners[c + 7]! - ay, vz = corners[c + 8]! - az;
        const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx;
        const det = ux * px + uy * py + uz * pz;
        if (Math.abs(det) < 1e-12) continue;
        const tx = ox - ax, ty = oy - ay, tz = oz - az;
        const s = (tx * px + ty * py + tz * pz) / det;
        if (s < 0 || s > 1) continue;
        const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux;
        const r = (dx * qx + dy * qy + dz * qz) / det;
        if (r < 0 || s + r > 1) continue;
        const t = (vx * qx + vy * qy + vz * qz) / det;
        if (t <= 1e-6 || t >= best) continue;
        best = t;
        found = this.order[i]!;
        if (any) return t;
      }
    }
    this.found = found;
    return found < 0 ? Infinity : best;
  }
}

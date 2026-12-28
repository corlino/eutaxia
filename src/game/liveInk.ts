import { BufferAttribute, BufferGeometry, DynamicDrawUsage } from 'three';
import type { Surface } from '../../server/shared.ts';
import { addInk, noInk, type Ink } from '../world/strokes.ts';

/** Each list in Ink, the name the paint knows it by, and how many numbers each corner has. */
const PARTS = [['positions', 'position', 3], ['normals', 'normal', 3], ['colors', 'color', 3], ['baked', 'baked', 3], ['lights', 'lightAt', 2]] as const;
const FIRST_ROOM = 4096;

/** A stroke still being drawn: more points may be added to its ends at any time. */
export interface LiveStroke {
  surface: Surface;
  stroke: number[];
  widths: number[];
}
/** One addition to the picture: which points it drew, how wide they were then, and where its corners start. */
interface Chunk {
  live: LiveStroke;
  from: number;
  widths: number[];
  corner: number;
}

/**
 * The picture of lines while they are drawn. Each movement adds only its own new stretch, so a drawing that has
 * taken an hour costs no more to add to than one just begun.
 */
export class LiveInk {
  geometry = new BufferGeometry();
  private space = 0;
  private corners = 0;
  /** What the line being drawn has added so far, in order. */
  private chunks: Chunk[] = [];
  private drawn = new Map<LiveStroke, number>();

  constructor(private readonly isolated: boolean) {}

  /** Draws whatever has been added to a stroke since last time. */
  extend(live: LiveStroke) {
    const drawn = this.drawn.get(live) ?? 0;
    const count = live.stroke.length / 2;
    if (count > drawn) this.draw(live, Math.max(0, drawn - 1), count);
  }

  /** The line is finished, and its last stretch has tapered: draws again from the first point whose width has changed. */
  settle() {
    const first = this.chunks.findIndex(({ live, from, widths }) => widths.some((width, i) => width !== live.widths[from + i]));
    if (first >= 0) {
      const again = new Map<LiveStroke, number>();
      for (const { live, from } of this.chunks.slice(first)) if (!again.has(live)) again.set(live, from);
      this.corners = this.chunks[first]!.corner;
      for (const [live, from] of again) this.draw(live, from, live.stroke.length / 2);
    }
    this.chunks = [];
    this.drawn.clear();
  }

  private draw(live: LiveStroke, from: number, to: number) {
    const widths = live.widths.slice(from, to);
    const ink = noInk();
    addInk(ink, live.surface, { strokes: [live.stroke.slice(from * 2, to * 2)], widths: [widths] }, this.isolated);
    this.chunks.push({ live, from, widths, corner: this.corners });
    this.drawn.set(live, to);
    this.append(ink);
  }

  private append(ink: Ink) {
    const more = ink.positions.length / 3;
    if (this.corners + more > this.space) this.grow(this.corners + more);
    for (const [list, name, size] of PARTS) {
      const attribute = this.geometry.getAttribute(name) as BufferAttribute;
      attribute.array.set(ink[list], this.corners * size);
      // Only this stretch is sent to the graphics card.
      attribute.addUpdateRange(this.corners * size, more * size);
      attribute.needsUpdate = true;
    }
    this.corners += more;
    this.geometry.setDrawRange(0, this.corners);
  }

  /** Moves to a space twice the size, which happens ever more rarely. */
  private grow(least: number) {
    const old = this.geometry;
    this.space = Math.max(FIRST_ROOM, this.space * 2, least);
    this.geometry = new BufferGeometry();
    for (const [, name, size] of PARTS) {
      const array = new Float32Array(this.space * size);
      const before = old.getAttribute(name) as BufferAttribute | undefined;
      if (before) array.set((before.array as Float32Array).subarray(0, this.corners * size));
      this.geometry.setAttribute(name, new BufferAttribute(array, size).setUsage(DynamicDrawUsage));
    }
    old.dispose();
  }
}

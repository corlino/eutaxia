import type { Surface } from '../../server/shared.ts';
import { addInk, noInk } from '../world/strokes.ts';
import { InkMesh } from './inkMesh.ts';

/** A stroke still being drawn: more points may be added to its end at any time. */
export interface LiveStroke {
  surface: Surface;
  stroke: number[];
  widths: number[];
}

/**
 * The picture of lines while they are drawn. Each movement adds only its own new stretch, so a drawing that has
 * taken an hour costs no more to add to than one just begun.
 */
export class LiveInk {
  private readonly mesh = new InkMesh();
  /** Where the line being drawn began in the picture. */
  private began = this.mesh.mark();
  /** Its strokes, one for each surface it has crossed, and how many points of each are drawn. */
  private drawn = new Map<LiveStroke, number>();

  constructor(private readonly isolated: boolean) {}

  get geometry() {
    return this.mesh.geometry;
  }

  /** Draws whatever has been added to a stroke since last time. */
  extend(live: LiveStroke) {
    const drawn = this.drawn.get(live) ?? 0;
    const count = live.stroke.length / 2;
    if (count <= drawn) return;
    this.draw(live, Math.max(0, drawn - 1));
    this.drawn.set(live, count);
  }

  /** The line is finished and its ends have tapered, so it is drawn once more in one piece. */
  settle() {
    if (!this.drawn.size) return;
    this.mesh.cut(this.began);
    for (const live of this.drawn.keys()) this.draw(live, 0);
    this.began = this.mesh.mark();
    this.drawn.clear();
  }

  private draw({ surface, stroke, widths }: LiveStroke, from: number) {
    const ink = noInk();
    addInk(ink, surface, { strokes: [stroke.slice(from * 2)], widths: [widths.slice(from)] }, this.isolated);
    this.mesh.add(ink);
  }
}

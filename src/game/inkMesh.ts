import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Sphere, Vector3 } from 'three';
import type { Ink } from '../world/strokes.ts';

/** What the paint needs at each corner: the kind of number, how many (in fours of bytes, as graphics cards prefer), and how to pack it. */
const PARTS = [
  { name: 'position', list: 'positions', from: 3, size: 3, kind: Float32Array, scale: 1 },
  { name: 'normal', list: 'normals', from: 3, size: 4, kind: Int8Array, scale: 127 },
  // Pens are dark, and 256 steps are too few for that.
  { name: 'color', list: 'colors', from: 3, size: 4, kind: Uint16Array, scale: 65535 },
  { name: 'baked', list: 'baked', from: 3, size: 4, kind: Uint8Array, scale: 255 },
  { name: 'lightAt', list: 'lights', from: 2, size: 2, kind: Float32Array, scale: 1 },
] as const;
const FIRST_ROOM = 256;

/** A picture of lines that can be added to without touching what is already there. */
export class InkMesh {
  geometry = new BufferGeometry();
  corners = 0;
  private indices = 0;
  private space = 0;
  private indexSpace = 0;

  /** Adds lines. They fade in from the time `born`, in seconds, or show at once if it is 0. */
  add(ink: Ink, born = 0) {
    const more = ink.positions.length / 3;
    const moreIndices = ink.index.length;
    if (!more) return;
    if (this.corners + more > this.space || this.indices + moreIndices > this.indexSpace) this.grow(this.corners + more, this.indices + moreIndices);
    const start = this.corners;
    for (const { name, list, from, size, scale } of PARTS) {
      const attribute = this.geometry.getAttribute(name) as BufferAttribute;
      const { array } = attribute;
      const values = ink[list];
      for (let i = 0; i < more; i++) for (let k = 0; k < from; k++) {
        const value = values[i * from + k]!;
        array[(start + i) * size + k] = scale === 1 ? value : Math.round(Math.min(1, value) * scale);
      }
      changed(attribute, start * size, more * size);
    }
    const birth = this.geometry.getAttribute('born') as BufferAttribute;
    birth.array.fill(born, start, start + more);
    changed(birth, start, more);
    const index = this.geometry.getIndex()!;
    for (let i = 0; i < moreIndices; i++) index.array[this.indices + i] = start + ink.index[i]!;
    changed(index, this.indices, moreIndices);
    this.corners += more;
    this.indices += moreIndices;
    this.geometry.setDrawRange(0, this.indices);
  }

  /** Remembers how much there is, to come back to with `cut`. */
  mark = () => ({ corners: this.corners, indices: this.indices });
  cut({ corners, indices }: { corners: number; indices: number }) {
    this.corners = corners;
    this.indices = indices;
    this.geometry.setDrawRange(0, indices);
  }

  /** Moves to a space twice the size, which happens ever more rarely. */
  private grow(corners: number, indices: number) {
    const old = this.geometry;
    this.space = Math.max(FIRST_ROOM, corners > this.space ? Math.max(this.space * 2, corners) : this.space);
    this.indexSpace = Math.max(FIRST_ROOM * 3, indices > this.indexSpace ? Math.max(this.indexSpace * 2, indices) : this.indexSpace);
    this.geometry = new BufferGeometry();
    const move = <T extends Float32Array | Int8Array | Uint8Array | Uint16Array | Uint32Array>(before: BufferAttribute | null | undefined, array: T, size: number, used: number, share: boolean) => {
      if (before) array.set((before.array as T).subarray(0, used * size));
      return new BufferAttribute(array, size, share).setUsage(DynamicDrawUsage);
    };
    for (const { name, size, kind, scale } of PARTS) {
      this.geometry.setAttribute(name, move(old.getAttribute(name) as BufferAttribute | undefined, new kind(this.space * size), size, this.corners, scale !== 1));
    }
    this.geometry.setAttribute('born', move(old.getAttribute('born') as BufferAttribute | undefined, new Float32Array(this.space), 1, this.corners, false));
    this.geometry.setIndex(move(old.getIndex(), new Uint32Array(this.indexSpace), 1, this.indices, false));
    // A whole room and its bridges, so it need not be measured each time.
    this.geometry.boundingSphere = new Sphere(new Vector3(0, 2, 0), 15.5);
    old.dispose();
  }
}

/** Only this stretch is sent to the graphics card. */
function changed(attribute: BufferAttribute, start: number, count: number) {
  attribute.addUpdateRange(start, count);
  attribute.needsUpdate = true;
}

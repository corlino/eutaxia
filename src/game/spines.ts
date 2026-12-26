import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RGFormat, UnsignedByteType, Vector3, type Camera } from 'three';
import { BOOKS_PER_ROOM, TITLE_LENGTH } from '../engine/constants.ts';
import type { Location } from '../engine/location.ts';
import { at, BOOK, bookPlace } from '../world/plan.ts';
import type { TitlesReply, TitlesRequest } from '../worker/titles.worker.ts';

/** Titles down the spines of books close enough to read. Farther ones are too small to see, so are never worked out. */
export const SPINE = { near: 2.6, far: 3.6, size: 0.029, length: 0.215 };
/** A picture of the alphabet: one square for each letter, with the letter starting `pad` letter-heights in. */
export const LETTERS = { square: 64, size: 46, pad: 9 / 46, count: 26 };
const BLANK = 255;
/** For each book, a row for each letter (which one, where it starts) and a last one (how faded in it is, its size). */
const ROWS = TITLE_LENGTH + 1;
const BATCH = 6;
const ROOMS = 24;
const FADE_SECONDS = 0.6;

type Room = { data: Uint8Array<ArrayBuffer>; asked: Uint8Array };

const PLACES = Array.from({ length: BOOKS_PER_ROOM }, (_, slot) => {
  const { angle, along, bottom } = bookPlace(slot);
  const [x, z] = at(angle, BOOK.face, along);
  const [nx, nz] = at(angle, 1, 0);
  return { x, y: bottom + BOOK.height / 2, z, nx, nz };
});

let written = 0;
/** How many titles have been put on spines since the game began, for the debug readout. */
export const titlesWritten = () => written;

export class SpineTitles {
  private data = new Uint8Array(BOOKS_PER_ROOM * ROWS * 2);
  readonly texture = new DataTexture(this.data, BOOKS_PER_ROOM, ROWS, RGFormat, UnsignedByteType);
  readonly letters: CanvasTexture;
  private widths: number[] = [];
  private rooms = new Map<string, Room>();
  private shown = '';
  private fading = new Set<number>();
  private worker: Worker | null = null;
  private waiting: { id: number; room: Room; slots: number[] } | null = null;
  private last = 0;
  private ready = false;

  constructor() {
    this.texture.unpackAlignment = 1;
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    const canvas = document.createElement('canvas');
    canvas.width = LETTERS.square * LETTERS.count;
    canvas.height = LETTERS.square;
    this.letters = new CanvasTexture(canvas);
    this.letters.minFilter = LinearMipmapLinearFilter;
    this.letters.magFilter = LinearFilter;
    this.letters.anisotropy = 4;
    const font = `${LETTERS.size}px Gelasio, Georgia, serif`;
    void document.fonts.load(font).catch(() => {}).then(() => {
      const pen = canvas.getContext('2d')!;
      pen.fillStyle = '#fff';
      pen.font = font;
      for (let i = 0; i < LETTERS.count; i++) {
        const letter = String.fromCharCode(65 + i);
        this.widths[i] = pen.measureText(letter).width / LETTERS.size;
        // Capitals stand about 0.7 of the size high, so this puts them in the middle.
        pen.fillText(letter, LETTERS.square * (i + LETTERS.pad * (LETTERS.size / LETTERS.square)), LETTERS.square / 2 + LETTERS.size * 0.34);
      }
      this.letters.needsUpdate = true;
      this.ready = true;
    });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.waiting = null;
    this.texture.dispose();
    this.letters.dispose();
  }

  /** Once a frame. `sign` is -1 in rooms turned half way round. */
  update(id: string, room: Location, camera: Camera, sign: number, seconds: number, settled: boolean) {
    if (id !== this.shown) {
      this.shown = id;
      this.fading.clear();
      this.data.fill(0);
      const known = this.rooms.get(id);
      if (known) this.data.set(known.data);
      this.texture.needsUpdate = true;
    }
    for (const slot of this.fading) {
      const at = (TITLE_LENGTH * BOOKS_PER_ROOM + slot) * 2;
      this.data[at] = Math.min(255, this.data[at]! + Math.max(1, (seconds / FADE_SECONDS) * 255));
      if (this.data[at] === 255) this.fading.delete(slot);
      this.texture.needsUpdate = true;
    }
    if (this.ready && settled && !this.waiting) this.ask(id, room, camera, sign);
  }

  private look = new Vector3();

  /** Asks for unread titles, those close by and in the middle of the view first. */
  private ask(id: string, location: Location, camera: Camera, sign: number) {
    const { x, y, z } = camera.position;
    // Too far from every bookcase, such as in the middle of the room.
    if (Math.hypot(x, z) < BOOK.face) return;
    const look = camera.getWorldDirection(this.look);
    let room = this.rooms.get(id);
    const found: { slot: number; order: number }[] = [];
    PLACES.forEach((place, slot) => {
      if (room?.asked[slot]) return;
      const [dx, dy, dz] = [place.x * sign - x, place.y - y, place.z * sign - z];
      const distance = Math.hypot(dx, dy, dz);
      if (distance > SPINE.far || dx * place.nx * sign + dz * place.nz * sign > 0) return;
      const turn = (dx * look.x + dy * look.y + dz * look.z) / distance;
      if (turn > 0.4) found.push({ slot, order: distance * (1.6 - turn) });
    });
    if (!found.length) return;
    if (!room) {
      if (this.rooms.size >= ROOMS) this.rooms.delete(this.rooms.keys().next().value!);
      this.rooms.set(id, room = { data: new Uint8Array(this.data.length), asked: new Uint8Array(BOOKS_PER_ROOM) });
    }
    const slots = found.sort((a, b) => a.order - b.order).slice(0, BATCH).map(({ slot }) => slot);
    for (const slot of slots) room.asked[slot] = 1;
    this.waiting = { id: ++this.last, room, slots };
    this.wake().postMessage({ id: this.last, room: location, slots } satisfies TitlesRequest);
  }

  private wake(): Worker {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('../worker/titles.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<TitlesReply>) => {
      if (this.waiting?.id !== data.id) return;
      const { room, slots } = this.waiting;
      this.waiting = null;
      data.titles.forEach((title, i) => this.write(room, slots[i]!, title));
    };
    // Spines without titles are still books, so this only stops asking for more.
    this.worker.onerror = (event) => console.error('The spine titles stopped.', event.message);
    return this.worker;
  }

  private write(room: Room, slot: number, title: string) {
    written++;
    const wide = [...title].map((letter) => (letter === ' ' ? 0.3 : this.widths[letter.charCodeAt(0) - 65]!) + 0.06);
    const total = wide.reduce((sum, each) => sum + each, 0);
    const size = Math.min(1, SPINE.length / (total * SPINE.size));
    let along = (SPINE.length - total * size * SPINE.size) / 2;
    const put = (row: number, one: number, two: number) => {
      const at = (row * BOOKS_PER_ROOM + slot) * 2;
      room.data[at] = one;
      room.data[at + 1] = two;
      if (this.rooms.get(this.shown) !== room) return;
      this.data[at] = row === TITLE_LENGTH ? 0 : one;
      this.data[at + 1] = two;
    };
    for (let i = 0; i < TITLE_LENGTH; i++) {
      const letter = title[i];
      put(i, letter && letter !== ' ' ? letter.charCodeAt(0) - 65 : BLANK, Math.round((along / SPINE.length) * 255));
      along += (wide[i] ?? 0) * size * SPINE.size;
    }
    put(TITLE_LENGTH, 255, Math.round(size * 255));
    if (this.rooms.get(this.shown) !== room) return;
    this.fading.add(slot);
    this.texture.needsUpdate = true;
  }
}

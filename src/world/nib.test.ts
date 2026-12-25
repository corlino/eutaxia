import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../server/shared.ts';
import { bend, finish, liftNib, moveNib, pressNib, type Nib, type Placed } from './nib.ts';

/** Draws straight across at a steady speed, with a move every `every` milliseconds. */
function draw(speed: number, { every = 8, pressure, length = 400 }: { every?: number; pressure?: number; length?: number } = {}) {
  let nib: Nib = pressNib({ x: 0, y: 0, time: 0, pressure });
  const nibs = [nib];
  for (let time = every; time * speed <= length; time += every) nibs.push(nib = moveNib(nib, { x: time * speed, y: 0, time, pressure }));
  return nibs;
}
const settled = (nibs: Nib[]) => nibs.at(-1)!.width;

describe('the nib', () => {
  it('is thicker when slow and thinner when fast, around the usual width', () => {
    expect(settled(draw(0.1))).toBeGreaterThan(70);
    expect(settled(draw(0.7))).toBeCloseTo(55, 0);
    expect(settled(draw(3))).toBeLessThan(40);
  });
  it('gives the same width however often the mouse reports', () => {
    expect(settled(draw(1, { every: 1 }))).toBeCloseTo(settled(draw(1, { every: 16 })), 0);
    // Some browsers give several moves the same time.
    let nib = pressNib({ x: 0, y: 0, time: 0 });
    for (let i = 1; i <= 100; i++) nib = moveNib(nib, { x: i * 4, y: 0, time: Math.ceil(i / 4) * 16 });
    expect(nib.width).toBeCloseTo(settled(draw(1)), -1);
  });
  it('follows a pen\'s pressure instead, whatever its speed', () => {
    const [light, hard] = [0.1, 0.9].map((pressure) => settled(draw(1, { pressure })));
    expect(hard!).toBeGreaterThan(light! * 1.6);
    expect(settled(draw(3, { pressure: 0.5 }))).toBeCloseTo(settled(draw(0.1, { pressure: 0.5 })), 5);
  });
  it('ends exactly where the hand did, and smooths its shake', () => {
    const last = liftNib(draw(1).at(-1)!);
    expect([last.x, last.y]).toEqual([400, 0]);
    let nib = pressNib({ x: 0, y: 0, time: 0 });
    let furthest = 0;
    for (let i = 1; i < 100; i++) {
      nib = moveNib(nib, { x: i * 5, y: i % 2 ? 2 : -2, time: i * 8 });
      if (i > 10) furthest = Math.max(furthest, Math.abs(nib.y));
    }
    expect(furthest).toBeLessThan(1.2);
  });
  it('bends through a sharp turn without corners, and arrives', () => {
    const way = [{ x: 0, y: 0 }, ...bend({ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 })];
    expect(way.at(-1)).toEqual({ x: 40, y: 40 });
    const turns = way.slice(2).map((c, i) => {
      const [a, b] = [way[i]!, way[i + 1]!];
      return Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x));
    });
    expect(Math.max(...turns)).toBeLessThan(0.2);
    expect(bend({ x: 3, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 3 })).toEqual([{ x: 3, y: 3 }]);
  });
  it('tapers both ends, but not where a line crosses to another surface, and leaves dots whole', () => {
    const [one, two]: [number[], number[]] = [[], []];
    const line: Placed[] = Array.from({ length: 21 }, (_, i) => {
      const widths = i < 10 ? one : two;
      return { widths, index: widths.push(0) - 1, travelled: i * 10, width: 60 };
    });
    finish(line, 200);
    expect(one[0]).toBe(21);
    expect(two.at(-1)).toBe(21);
    expect([one.at(-1), two[0]]).toEqual([60, 60]);
    const dot: number[] = [0];
    finish([{ widths: dot, index: 0, travelled: 0, width: 80 }], 0);
    expect(dot).toEqual([55]);
  });
  it('never makes a width the API refuses', () => {
    for (const pressure of [undefined, 0.001, 1]) for (const speed of [0.001, 50]) {
      const widths = [0, 0, 0];
      finish(widths.map((_, index) => ({ widths, index, travelled: index * 100, width: settled(draw(speed, { pressure, length: speed * 400 })) })), 200);
      for (const width of widths) {
        expect(width).toBeGreaterThanOrEqual(LIMITS.widths.least);
        expect(width).toBeLessThanOrEqual(LIMITS.widths.most);
      }
    }
  });
});

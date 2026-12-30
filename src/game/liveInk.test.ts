import { expect, it } from 'vitest';
import type { BufferAttribute } from 'three';
import { addInk, noInk } from '../world/strokes.ts';
import { LiveInk, type LiveStroke } from './liveInk.ts';

const begin = (surface: LiveStroke['surface'] = 'wall-0'): LiveStroke => ({ surface, stroke: [], widths: [] });
const add = (live: LiveStroke, i: number) => {
  live.stroke.push(i * 7 - 900, 700 + Math.round(Math.sin(i / 5) * 60));
  live.widths.push(50 + (i % 7));
};
/** Every triangle drawn, as text. */
function triangles(numbers: ArrayLike<number>, index: ArrayLike<number>, count: number) {
  const all: string[] = [];
  for (let i = 0; i < count; i += 3) all.push([0, 1, 2].flatMap((c) => [0, 1, 2].map((k) => numbers[index[i + c]! * 3 + k]!.toFixed(4))).join());
  return all;
}
const picture = (ink: LiveInk) => triangles(ink.geometry.getAttribute('position').array, ink.geometry.getIndex()!.array, ink.geometry.drawRange.count);

it('looks the same as drawing the finished lines in one go, tapered ends and corners included', () => {
  const live = new LiveInk(false);
  const strokes = [begin('wall-0'), begin('wall-1'), begin('wall-0')];
  // Lines one and two are one movement round a corner. The third comes after the hand has lifted.
  for (const stroke of strokes.slice(0, 2)) for (let i = 0; i < 40; i++) {
    add(stroke, i);
    if (i % 3 === 0 || i === 39) live.extend(stroke);
  }
  for (let i = 36; i < 40; i++) strokes[1]!.widths[i] = 20;
  live.settle();
  add(strokes[2]!, 0);
  live.extend(strokes[2]!);
  live.settle();
  const whole = noInk();
  for (const { surface, stroke, widths } of strokes) addInk(whole, surface, { strokes: [stroke], widths: [widths] });
  expect(picture(live)).toEqual(triangles(new Float32Array(whole.positions), whole.index, whole.index.length));
});

it('costs no more to add to a long drawing than to a short one', () => {
  const live = new LiveInk(false);
  const stroke = begin();
  const sent: number[] = [];
  for (let i = 0; i < 5000; i++) {
    add(stroke, i % 250);
    const before = live.geometry;
    live.extend(stroke);
    const position = live.geometry.getAttribute('position') as BufferAttribute;
    if (live.geometry === before) sent.push(position.updateRanges.reduce((n, range) => n + range.count, 0));
    position.clearUpdateRanges();
  }
  expect(sent.length).toBeGreaterThan(4980); // it moves to a bigger space only a few times
  expect(Math.max(...sent)).toBeLessThan(200);
});

import { describe, expect, it } from 'vitest';
import { add, display, fromBigInt, signedModulo, toBigInt , gap } from './digits.ts';
import { applySteps, displayAddress, originRoom, parseAddress, plainAddress, place } from './location.ts';
import { classify, DOORWAYS, fromSlot, randomStart, toSlot, type Room } from './rooms.ts';

const samples = [0n, 1n, -1n, 28n, 29n, -30n, 999_999n, -1_000_000n, 7n ** 60n, -(7n ** 60n), 29n ** 300n, -(29n ** 300n), 10n ** 500n + 7731n];
const room = (f: number, q: number, r: number): Room => originRoom(place(f, q, r).origin);

describe('numbers of any size', () => {
  it('survive storage', () => {
    for (const n of samples) expect(toBigInt(fromBigInt(n))).toBe(n);
  });
  it('add steps exactly, including carries and crossing zero', () => {
    for (const n of samples) for (const step of [0, 1, -1, 5, -29, 1000, -100_000]) {
      expect(toBigInt(add(fromBigInt(n), step))).toBe(n + BigInt(step));
    }
  });
  it('give true remainders for negatives', () => {
    for (const n of samples) for (const m of [2, 3]) {
      const want = ((n % BigInt(m)) + BigInt(m)) % BigInt(m);
      expect(signedModulo(fromBigInt(n), m)).toBe(Number(want));
    }
  });
  it('shorten to their real first and last digits', () => {
    expect(display(fromBigInt(-93n))).toBe('-93');
    for (const n of [7n ** 60n, -(7n ** 60n), 7n ** 400n, -(7n ** 400n), 10n ** 500n * 4n + 7731n]) {
      const text = n.toString().replace('-', '');
      expect(display(fromBigInt(n))).toBe(`${n < 0n ? '-' : ''}${text.slice(0, 4)}…${text.slice(-4)}`);
    }
  });
});

describe('honeycomb rules', () => {
  const isolated = (f: number, q: number, r: number) => classify(room(f, q, r)).type === 'isolated';
  it('matches the rules table, with F0 R0,0 isolated', () => {
    expect([0, 1, 2].map((q) => isolated(0, q, 0))).toEqual([true, false, false]);
    expect([0, 1, 2].map((q) => isolated(1, q, 0))).toEqual([false, false, true]);
    expect(isolated(-1, -1, 0)).toBe(true);
  });
  it('bridges join opposite-facing bridged rooms, and a computer is within two moves', () => {
    for (let f = -2; f <= 2; f++) for (let q = -4; q <= 4; q++) for (let r = -4; r <= 4; r++) {
      const here = classify(room(f, q, r));
      expect(classify(room(f + 1, q, r)).facing).not.toBe(here.facing);
      if (here.type === 'isolated') continue;
      const sign = here.facing === '+' ? 1 : -1;
      const reach = DOORWAYS.map(([a, b]) => [q + sign * a, r + sign * b] as const);
      for (const [a, b] of reach) {
        const there = classify(room(f, a, b));
        expect(there.type).toBe('bridged');
        expect(there.facing).not.toBe(here.facing);
      }
      expect([[q, r] as const, ...reach].some(([a, b]) => isolated(f + 1, a, b) || isolated(f - 1, a, b))).toBe(true);
    }
  });
  it('numbers all 672 books once', () => {
    for (let slot = 0; slot < 672; slot++) {
      const { wall, shelf, volume } = fromSlot(slot);
      expect(toSlot(wall, shelf, volume)).toBe(slot);
    }
    expect(fromSlot(671)).toEqual({ wall: 3, shelf: 7, volume: 32 });
  });
  it('starts players within floors ±20 and rooms ±200', () => {
    expect(randomStart(() => 0)).toEqual({ floor: -20, q: -200, r: -200 });
    expect(randomStart(() => 0.999999)).toEqual({ floor: 20, q: 200, r: 200 });
  });
});

describe('addresses', () => {
  const text = 'F12 · R408,-93 · W2 · S5 · V17';
  it('reads and writes the format in the rules', () => {
    const found = parseAddress(text)!;
    expect(found.slot).toBe(toSlot(2, 5, 17));
    expect(displayAddress(originRoom(found.origin), found.slot)).toBe(text);
    expect(plainAddress(originRoom(found.origin), found.slot, 212)).toBe(`${text} · P212`);
    expect(parseAddress('f12 r408, -93 w2 s5 v17 p212')?.page).toBe(212);
    expect(parseAddress('F-0 R0,0')?.origin).toEqual(place(0, 0, 0).origin);
  });
  it('rejects anything that is not a place', () => {
    for (const bad of ['', 'F1', 'F1 R2', 'F1 R2,3 W4 S1 V1', 'F1 R2,3 W1 S8 V1', 'F1 R2,3 W1 S1 V33', 'F1 R2,3 W1 S1 V1 P411', 'F1 R2,3 W1', `F${'9'.repeat(1001)} R0,0`]) {
      expect(parseAddress(bad), bad.slice(0, 30)).toBeNull();
    }
  });
  it('applies steps, and long addresses have no plain form', () => {
    expect(plainAddress(applySteps(room(5, 0, -1), { floor: -6, q: 1, r: 1 }))).toBe('F-1 · R1,0');
    expect(plainAddress(originRoom(place('9'.repeat(200), 0, 0).origin))).toBeNull();
  });
});

describe('gap', () => {
  it('finds small differences between numbers of any size, and refuses large ones', () => {
    const huge = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7 + 3) % 29);
    const edge = Uint8Array.from({ length: 5000 }, (_, i) => (i < 4000 ? 28 : 5));
    const odd = huge.slice();
    odd[0] = (odd[0]! + 1) % 29;
    for (const from of [fromBigInt(0n), fromBigInt(-3n), fromBigInt(10n ** 40n), huge, odd, edge]) {
      for (const step of [-16, -1, 0, 1, 7, 16]) expect(gap(from, add(from, step), 16)).toBe(step);
      expect(gap(from, add(from, 17), 16)).toBeNull();
      const other = from.length > 100 ? from.slice() : null;
      if (other) other[4500] = (other[4500]! + 1) % 29;
      if (other) expect(gap(from, other, 16)).toBeNull();
    }
    expect(gap(huge, fromBigInt(5n), 16)).toBeNull();
  });
});

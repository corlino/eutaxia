import { BASE } from './constants.ts';

/**
 * A floor or room number of any size, as little-endian base-29 digits with no trailing zeros.
 * The sign is folded in: 0, -1, 1, -2, 2 ... are stored as 0, 1, 2, 3, 4 ...
 *
 * Base 29 matches the book text, so nothing needs converting. BigInt is only used for the
 * short numbers people type: Safari and Firefox cannot hold a book-sized one.
 */
export type Coord = Uint8Array<ArrayBuffer>;

/** Longest number a player can type. Far below every browser's BigInt limit. */
export const MAX_TYPED_DIGITS = 1000;

export function trim(digits: Uint8Array): Coord {
  let n = digits.length;
  while (n > 0 && digits[n - 1] === 0) n--;
  return Uint8Array.from(digits.subarray(0, n));
}

export function fromBigInt(value: bigint): Coord {
  let z = value >= 0n ? value * 2n : value * -2n - 1n;
  const out: number[] = [];
  const base = BigInt(BASE);
  while (z > 0n) {
    out.push(Number(z % base));
    z /= base;
  }
  return Uint8Array.from(out);
}

/** Only for short numbers. */
export function toBigInt(coord: Coord): bigint {
  let z = 0n;
  for (let i = coord.length - 1; i >= 0; i--) z = z * BigInt(BASE) + BigInt(coord[i]!);
  return z % 2n === 0n ? z / 2n : -(z + 1n) / 2n;
}

/** Adds a small whole number, such as the steps a player has walked. */
export function add(coord: Coord, step: number): Coord {
  if (step === 0) return coord;
  if (coord.length <= 20) return fromBigInt(toBigInt(coord) + BigInt(step));
  // Large enough that the step cannot cross zero, so work on the stored form directly.
  const negative = modulo(coord, 2) === 1;
  let carry = negative ? -2 * step : 2 * step;
  const out = new Uint8Array(coord.length + 1);
  out.set(coord);
  for (let i = 0; carry !== 0; i++) {
    const v = out[i]! + carry;
    const digit = ((v % BASE) + BASE) % BASE;
    out[i] = digit;
    carry = (v - digit) / BASE;
  }
  return trim(out);
}

/** How much must be added to `from` to reach `to`, or null if that is more than `most`. */
export function gap(from: Coord, to: Coord, most: number): number | null {
  if (Math.max(from.length, to.length) <= 30) {
    const exact = toBigInt(to) - toBigInt(from);
    return exact >= -BigInt(most) && exact <= BigInt(most) ? Number(exact) : null;
  }
  if (Math.min(from.length, to.length) <= 20) return null;
  // Close numbers differ only by a little in their last digits. Guess from those, then check every digit.
  const low = (coord: Coord) => coord.subarray(0, 8).reduceRight((total, digit) => total * BASE + digit, 0);
  const wrap = BASE ** 8;
  let stored = low(to) - low(from);
  if (stored > wrap / 2) stored -= wrap;
  if (stored < -wrap / 2) stored += wrap;
  const step = (modulo(from, 2) === 1 ? -stored : stored) / 2;
  if (!Number.isInteger(step) || Math.abs(step) > most) return null;
  const reached = add(from, step);
  return reached.length === to.length && reached.every((digit, i) => digit === to[i]) ? step || 0 : null;
}

/** Remainder of the stored (unsigned) form. */
function modulo(coord: Coord, m: number): number {
  let r = 0;
  for (let i = coord.length - 1; i >= 0; i--) r = (r * BASE + coord[i]!) % m;
  return r;
}

/** True remainder of the signed number, 0 to m - 1. */
export function signedModulo(coord: Coord, m: number): number {
  const z = modulo(coord, 2 * m);
  return z % 2 === 0 ? z / 2 : (m - (((z + 1) / 2) % m)) % m;
}

/** Full number if short, otherwise its first and last digits, for example "-4821…7731". */
export function display(coord: Coord, maxDigits = 12): string {
  if (coord.length <= 40) {
    const text = toBigInt(coord).toString();
    if (text.replace('-', '').length <= maxDigits) return text;
    const sign = text.startsWith('-') ? '-' : '';
    const size = text.slice(sign.length);
    return `${sign}${size.slice(0, 4)}…${size.slice(-4)}`;
  }
  const negative = modulo(coord, 2) === 1;
  let log = 0;
  for (let i = coord.length - 12; i < coord.length; i++) log = (log + coord[i]!) / BASE;
  const power = Math.log10(log) + coord.length * Math.log10(BASE) - Math.log10(2);
  const first = Math.min(9999, Math.floor(10 ** (power - Math.floor(power) + 3)));
  const last = modulo(coord, 20_000);
  const tail = (negative ? (last + 1) / 2 : last / 2) % 10_000;
  return `${negative ? '-' : ''}${first}…${String(tail).padStart(4, '0')}`;
}

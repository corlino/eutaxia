// Feasibility spike (not production code). Runs in node and in Safari's `jsc`.
// Address <-> full 1,312,000-character book, with no big-number library:
// integers are held as little-endian base-29 digits, so every step is linear.
const out = typeof print === 'function' ? print : console.log;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const L = 1312000, HALF = L / 2, B = 29, BOOKS = 672;
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ .,';

// ---- small whole number -> digits, signed numbers stored as 0,-1,1,-2,2...
const zig = n => (n >= 0 ? 2 * n : -2 * n - 1);
const unzig = z => (z % 2 ? -(z + 1) / 2 : z / 2);
function digits(n) { const a = []; while (n > 0) { a.push(n % B); n = Math.floor(n / B); } return Uint8Array.from(a); }
function small(d) { let n = 0; for (let i = d.length - 1; i >= 0; i--) n = n * B + d[i]; return n; }

// ---- room (three digit strings) + slot 0..671  <->  book index
function toIndex(c, slot) {
  const N = new Uint8Array(L); let carry = slot;
  for (let i = 0; i < L; i++) {
    const s = c[i % 3], j = (i / 3) | 0;
    const v = (j < s.length ? s[j] : 0) * BOOKS + carry;
    N[i] = v % B; carry = (v / B) | 0;
  }
  return N; // anything past digit L wraps
}
function fromIndex(N) {
  const c = [0, 1, 2].map(k => new Uint8Array(Math.ceil((L - k) / 3))); let rem = 0;
  for (let i = L - 1; i >= 0; i--) { const v = rem * B + N[i]; c[i % 3][(i / 3) | 0] = (v / BOOKS) | 0; rem = v % BOOKS; }
  return { c, slot: rem };
}

// ---- reversible scramble: 4 Feistel rounds over base-29 digits
function key(d, from, to, salt) {
  let a = 0x9e3779b9 ^ salt, b = 0x243f6a88, c = 0xb7e15162, e = 0xdeadbeef ^ salt;
  for (let i = from; i < to; i += 4) {
    const w = d[i] | d[i + 1] << 8 | d[i + 2] << 16 | d[i + 3] << 24;
    a = Math.imul(a ^ w, 0x85ebca6b); a ^= a >>> 13; b = Math.imul(b + a | 0, 0xc2b2ae35); b ^= b >>> 16;
    c = Math.imul(c ^ b, 0x27d4eb2f); c ^= c >>> 15; e = Math.imul(e + c ^ w, 0x165667b1); e ^= e >>> 14; a = a + e | 0;
  }
  return [a, b, c, e];
}
function round(d, src, dst, salt, sign) {
  let [a, b, c, e] = key(d, src, src + HALF, salt);
  for (let i = dst; i < dst + HALF; i += 4) {
    let t = (a + b | 0) + e | 0; e = e + 1 | 0; a = b ^ b >>> 9; b = c + (c << 3) | 0; c = c << 21 | c >>> 11; c = c + t | 0; // sfc32
    t >>>= 0;
    for (let k = 0; k < 4; k++) { const g = t % B; t = (t / B) | 0; let v = d[i + k] + (sign > 0 ? g : B - g); d[i + k] = v >= B ? v - B : v; }
  }
}
function scramble(d) { round(d, 0, HALF, 1, 1); round(d, HALF, 0, 2, 1); round(d, 0, HALF, 3, 1); round(d, HALF, 0, 4, 1); return d; }
function unscramble(d) { round(d, HALF, 0, 4, -1); round(d, 0, HALF, 3, -1); round(d, HALF, 0, 2, -1); round(d, 0, HALF, 1, -1); return d; }

const read = (d, at, n) => { let s = ''; for (let i = at; i < at + n; i++) s += ABC[d[i]]; return s; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const time = (name, f, n = 12) => { const t = []; let r; for (let i = 0; i < n; i++) { const s = now(); r = f(); t.push(now() - s); } t.sort((x, y) => x - y); out(`${name}: median ${t[n >> 1].toFixed(1)} ms, worst ${t[n - 1].toFixed(1)} ms`); return r; };

// 1. ordinary address -> book -> address
const room = [12, 408, -93], slot = (2 - 1) * 224 + (5 - 1) * 32 + (17 - 1);
const book = time('address -> whole book', () => scramble(toIndex(room.map(n => digits(zig(n))), slot)));
out('F12 R408,-93 W2 S5 V17 opens: ' + read(book, 0, 60));
out('next volume opens:            ' + read(scramble(toIndex(room.map(n => digits(zig(n))), slot + 1)), 0, 60));
const back = time('whole book -> address', () => fromIndex(unscramble(book.slice())));
out('round trip: ' + JSON.stringify(back.c.map(d => unzig(small(d)))) + ' slot ok ' + (back.slot === slot));

// 2. search: phrase in random filler -> address -> book again
const phrase = 'THE LIBRARY IS UNLIMITED AND CYCLICAL.'; const at = 211 * 3200 + 1444;
const want = new Uint8Array(L); let s = 12345; for (let i = 0; i < L; i++) { s = Math.imul(s, 1664525) + 1013904223 | 0; want[i] = (s >>> 8) % B; }
for (let i = 0; i < phrase.length; i++) want[at + i] = ABC.indexOf(phrase[i]);
const hit = fromIndex(unscramble(want.slice())), again = scramble(toIndex(hit.c, hit.slot));
out('search round trip exact: ' + same(want, again) + ', page 212 holds: ' + read(again, at, phrase.length));
out('coordinate length: about ' + Math.round(hit.c[0].length * Math.log10(B)).toLocaleString() + ' decimal digits');
const count = new Array(B).fill(0); for (const v of book) count[v]++;
out('letter frequency spread: ' + (Math.min(...count) / (L / B)).toFixed(3) + ' to ' + (Math.max(...count) / (L / B)).toFixed(3) + ' of even');

// 3. the BigInt alternative
const bits = Math.ceil(L * Math.log2(B));
try {
  const big = BigInt('0x' + 'b7'.repeat(bits / 8 | 0));
  out('BigInt of ' + bits.toLocaleString() + ' bits: allowed'); let t = now(); big.toString(29); out('BigInt -> base 29: ' + (now() - t).toFixed(0) + ' ms');
  const pow = []; const parse = (d, lo, n, k) => { if (n <= 8) { let v = 0; for (let i = lo + n - 1; i >= lo; i--) v = v * B + (d[i] || 0); return BigInt(v); } return parse(d, lo, n / 2, k - 1) + parse(d, lo + n / 2, n / 2, k - 1) * pow[k - 1]; };
  t = now(); pow[3] = BigInt(B) ** 8n; for (let k = 4; k < 21; k++) pow[k] = pow[k - 1] ** 2n; parse(book, 0, 2 ** 21, 21); out('base 29 -> BigInt: ' + (now() - t).toFixed(0) + ' ms');
} catch (e) { out('BigInt of ' + bits.toLocaleString() + ' bits: FAILS, ' + e); }

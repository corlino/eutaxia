// Checks the rules doc: room types, bridges, 180-degree turns, "computer within two moves", stair fit.
const m3 = n => ((n % 3) + 3) % 3, odd = f => f & 1;
const isolated = (f, q, r) => m3(q - r) === (odd(f) ? 2 : 0);
const PLUS = [[1, 0], [0, -1], [-1, 1]], MINUS = PLUS.map(([a, b]) => [-a, -b]);
// orientation (+ or -) of doorways, forced by where bridged neighbours are
const face = (f, q, r) => ((m3(q - r) === 1) !== !!odd(f) ? '+' : '-');
let bad = [];
for (let f = -4; f <= 4; f++) for (let q = -9; q <= 9; q++) for (let r = -9; r <= 9; r++) {
  if (face(f, q, r) === face(f + 1, q, r)) bad.push('turn');
  if (isolated(f, q, r) && (isolated(f + 1, q, r) || isolated(f - 1, q, r))) bad.push('stacked isolated');
  if (isolated(f, q, r)) continue;
  const nb = (face(f, q, r) === '+' ? PLUS : MINUS).map(([a, b]) => [q + a, r + b]);
  for (const [a, b] of nb) { if (isolated(f, a, b)) bad.push('bridge to isolated'); if (face(f, a, b) === face(f, q, r)) bad.push('bridge turn'); }
  const near = [[q, r], ...nb]; if (!near.some(([a, b]) => isolated(f + 1, a, b) || isolated(f - 1, a, b))) bad.push('computer too far');
}
console.log('honeycomb rule violations:', bad.length, [...new Set(bad)]);
// stairs: two legs round one 120-degree corner, 25 risers, one corner landing
const rise = 4.5, n = 25, riser = rise / n, slab = 0.2, w = 1.1;
console.log('riser', riser.toFixed(2));
for (const side of [4.4, 4.6, 4.8, 5.0, 5.4, 6.0]) for (const tread of [0.26, 0.28]) {
  const c = side - w * Math.tan(Math.PI / 6), land = 1.0, run = (n - 1) * tread, x0 = 0.3; // centreline leg, start inset
  const xa = run + land - (c - x0), slope = riser / tread;
  const head = (xa - x0) * slope - slab;              // clearance above the flight below
  const leg1 = c - x0 - land / 2, hCorner = leg1 * slope;
  const doorStart = c / 2 - 1.1, hDoor = hCorner + Math.max(0, doorStart - land / 2) * slope - slab; // over near edge of 2.2 m door
  console.log(`inner wall ${side} m, tread ${tread}: arrives ${xa.toFixed(2)}/${c.toFixed(2)} m, stair headroom ${head.toFixed(2)} m, clearance over door ${hDoor.toFixed(2)} m`);
}
// visible rooms
for (const sp of [18, 21, 24]) console.log('spacing', sp, 'm: rooms within 70 m =', Math.round(4 / 3 * Math.PI * 70 ** 3 / (sp * sp * Math.sqrt(3) / 2 * 4.5)));
// chance of meeting a stranger's mark
for (const [F, R] of [[1e6, 1e6], [50, 500], [20, 200]]) { const rooms = (2 * F + 1) * (2 * R + 1) ** 2; console.log(`start range F±${F} R±${R}: ${rooms.toExponential(1)} rooms; with 10,000 marked, 1 in ${(rooms / 1e4).toExponential(1)}`); }

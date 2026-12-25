import { LINE } from './strokes.ts';

/**
 * How thick a line is at each moment. The method is perfect-freehand's (Steve Ruiz): follow the hand a
 * little loosely, take thickness from a pen's pressure or, without one, from speed, and taper both ends.
 * It works on the screen rather than on a surface, so a line keeps its thickness round a corner.
 */

/** Widths are saved in tenths of a stroke's 2 mm units. */
export const FINE = 10;
/** Milliseconds the line takes to catch up with the hand, which smooths out its shake. */
const FOLLOW = 10;
/** Milliseconds over which speed and pressure are evened out. */
const EVEN = { speed: 45, pressure: 15 };
/** Pixels a millisecond that give the usual width. Slower is thicker, faster is thinner. */
const USUAL_SPEED = 0.7;
/** Pixels over which a line grows from its tip, and how wide the tip is beside the rest. */
const TAPER = 16;
const TIP = 0.35;
/** A press that moves less than this many pixels is a dot. */
const DOT = 3;

export interface Press {
  x: number;
  y: number;
  /** In milliseconds. */
  time: number;
  /** From 0 to 1, for pens that feel it. Fingers and mice do not. */
  pressure?: number | undefined;
}
export interface Nib {
  x: number;
  y: number;
  /** Before tapering, in tenths of a unit. */
  width: number;
  hand: Press;
  /** Distance moved since the clock last did. */
  waiting: number;
  speed: number;
  pressure: number | undefined;
}

/** Half to one and a half times the usual width. */
const widthFor = (force: number) => LINE * FINE * (0.5 + Math.min(1, Math.max(0, force)));
const forceOf = ({ pressure, speed }: Pick<Nib, 'pressure' | 'speed'>) => (pressure === undefined ? 1 / (1 + speed / USUAL_SPEED) : pressure ** 0.7);

export function pressNib(hand: Press): Nib {
  const nib = { x: hand.x, y: hand.y, width: 0, hand, waiting: 0, speed: USUAL_SPEED, pressure: hand.pressure };
  return { ...nib, width: widthFor(forceOf(nib)) };
}

/** Where the line has got to once the hand is at `hand`. */
export function moveNib(nib: Nib, hand: Press): Nib {
  const passed = Math.max(0, hand.time - nib.hand.time);
  const catchUp = (over: number) => 1 - Math.exp(-passed / over);
  const moved = nib.waiting + Math.hypot(hand.x - nib.hand.x, hand.y - nib.hand.y);
  const speed = passed ? nib.speed + (moved / passed - nib.speed) * catchUp(EVEN.speed) : nib.speed;
  const pressure = hand.pressure === undefined || nib.pressure === undefined ? undefined : nib.pressure + (hand.pressure - nib.pressure) * catchUp(EVEN.pressure);
  const x = nib.x + (hand.x - nib.x) * catchUp(FOLLOW);
  const y = nib.y + (hand.y - nib.y) * catchUp(FOLLOW);
  return { x, y, width: widthFor(forceOf({ pressure, speed })), hand, waiting: passed ? 0 : moved, speed, pressure };
}

/** The last stretch, when the hand lifts: the line ends exactly where the hand did. */
export function liftNib(nib: Nib): Nib {
  return { ...nib, x: nib.hand.x, y: nib.hand.y };
}

/** Pixels between the points of a curve. */
const STEP = 5;
type Place = { x: number; y: number };
/**
 * A smooth bend from one place to another, drawn toward `by` on the way. Running from the middle of
 * each move to the middle of the next, by way of the point between, keeps fast lines from showing corners.
 */
export function bend(from: Place, by: Place, to: Place): Place[] {
  const steps = Math.max(1, Math.ceil((Math.hypot(by.x - from.x, by.y - from.y) + Math.hypot(to.x - by.x, to.y - by.y)) / STEP));
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
    return { x: a * from.x + b * by.x + c * to.x, y: a * from.y + b * by.y + c * to.y };
  });
}

/** The share of the full width at a distance from a line's end, in pixels. */
export const taper = (distance: number) => TIP + (1 - TIP) * Math.sqrt(Math.min(1, Math.max(0, distance / TAPER)));

/** One saved point of a line being drawn: its place in a list of widths, and how far along the line it is. */
export interface Placed {
  widths: number[];
  index: number;
  travelled: number;
  width: number;
}

/** Sets the final widths once a line's length is known. */
export function finish(line: readonly Placed[], length: number) {
  for (const { widths, index, travelled, width } of line) {
    widths[index] = Math.round(length < DOT ? LINE * FINE : width * Math.min(taper(travelled), taper(length - travelled)));
  }
}

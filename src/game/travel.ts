import type { Location } from '../engine/location.ts';
import { kindAfter, type RoomKind } from '../engine/rooms.ts';
import { STOREY } from '../world/plan.ts';
import { approach, arrivalSpot, departure, direct, NEARBY_STEPS, type Arrival } from '../world/route.ts';
import { EYE_HEIGHT, newWalker } from '../world/walk.ts';
import { library } from '../worker/library.ts';
import { captureMouse } from './mouse.ts';
import { currentRoom, highlight, putAt, useInterface, world } from './state.ts';

const LEAVING_SECONDS = 5;
const FADE_SECONDS = 0.7;
/** Metres of the second half: about five seconds with the slowing down at the end. */
const APPROACH = 115;
const wait = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000));

export function faceArrival({ x, z, target }: Arrival) {
  world.yaw = Math.atan2(x - target.x, z - target.z);
  world.pitch = Math.atan2(target.y - EYE_HEIGHT, Math.hypot(target.x - x, target.z - z));
}

let arrived: (() => void) | null = null;
/** Called by the player's frame loop when the second half ends. */
export const finishTrip = () => arrived?.();

/** Goes straight there if it is nearby, without fading or wandering. Returns false if it is too far. */
async function goDirect(to: Location): Promise<boolean> {
  const apart = await library.apart(currentRoom(), to, NEARBY_STEPS);
  const route = apart && direct(world.walker, apart, to.slot);
  if (!route) return false;
  const { floor } = world.walker.steps;
  const arrival = arrivalSpot(kindAfter(world.walker.kind, apart.floor, apart.q, apart.r), to.slot);
  const [from, last] = route.points.slice(-2);
  if (to.slot === undefined && from && last && !arrival.x && !arrival.z) {
    // An empty room has nothing to face, so keep looking the way the player was going.
    arrival.target = { x: (last.x - from.x) * 5, y: EYE_HEIGHT, z: (last.z - from.z) * 5 };
  }
  const end = new Promise<void>((done) => (arrived = done));
  world.trip = { stage: 'direct', route, speed: 0, arrival };
  await end;
  if (to.origin.kind === 'text' && JSON.stringify(to.origin) !== JSON.stringify(world.base.origin)) {
    // Count from the search result instead, so the found phrase is still marked in its book.
    world.base = { origin: to.origin, steps: to.steps };
    world.walker.steps = { floor: 0, q: 0, r: 0 };
    if (world.eye !== null) world.eye -= (floor + apart.floor) * STOREY;
  }
  return true;
}

/** The whole journey. The caller must already have checked the destination. */
export async function travelTo(to: Location) {
  const ui = useInterface.getState();
  ui.show({ at: 'travel' });
  highlight.restore(to);
  void captureMouse(); // so the player has the view back the moment they arrive
  const kind: Promise<RoomKind> = library.describe(to).then((about) => about.kind);
  let going = true;
  kind.then((there) => going && (world.ahead = { room: to, kind: there }), () => {}); // a failure is reported below
  try {
    if (!ui.calm && (await goDirect(to))) return;
    if (!ui.calm) {
      world.trip = { stage: 'leaving', route: departure(world.walker, 220), speed: 0 };
      await wait(LEAVING_SECONDS - FADE_SECONDS);
    }
    ui.setDark(true);
    await Promise.all([wait(FADE_SECONDS), kind]);
    world.trip = null;
    const there = await kind;
    const arrival = arrivalSpot(there, to.slot);
    putAt(to, there);
    if (ui.calm) {
      Object.assign(world.walker, { x: arrival.x, z: arrival.z });
      faceArrival(arrival);
      await wait(0.2);
      ui.setDark(false);
      await wait(FADE_SECONDS);
    } else {
      const { route, start } = approach(there, to.slot, APPROACH);
      world.walker = { ...newWalker(start.kind), ...start };
      const first = route.points[1]!;
      const from = route.points[0]!;
      world.yaw = Math.atan2(from.x - first.x, from.z - first.z);
      world.pitch = 0;
      const end = new Promise<void>((done) => (arrived = done));
      world.trip = { stage: 'arriving', route, speed: 30, arrival };
      ui.setDark(false);
      await end;
    }
  } finally {
    arrived = null;
    world.trip = null;
    going = false;
    world.ahead = null;
    ui.setDark(false);
    ui.show({ at: 'library' });
  }
}

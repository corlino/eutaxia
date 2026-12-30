import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Drawing, Surface } from '../../server/shared.ts';
import { Group, Mesh, type BufferGeometry } from 'three';
import type { Location } from '../engine/location.ts';
import type { RoomKind } from '../engine/rooms.ts';
import { DETAIL, MIDDLE, neighbourhood, reach, type NearbyRoom } from '../world/neighbourhood.ts';
import { addFarInk, addInk, noInk } from '../world/strokes.ts';
import { deskLight } from './deskLight.ts';
import { InkMesh } from './inkMesh.ts';
import { countMarks, fetchRooms, marksIn, namesKnown, REFRESH_SECONDS, refreshRooms, roomNames, type RoomMarks, type Wanted } from './marks.ts';
import { inkClock, inkMaterial, isLit } from './paint.ts';
import { currentRoom, world } from './state.ts';

/** This room, the ones across its bridges, and the ones directly above and below: where new marks are looked for most often. */
const isNear = (n: NearbyRoom) => Math.hypot(n.x, n.y, n.z) < 22 && (n.floor === 0 || (Math.abs(n.floor) === 1 && n.x === 0 && n.z === 0));
/** Thinnest line, in metres, for rooms this far away: about half a dot on a screen. Closer rooms show lines as they are. */
const FAR = [{ to: DETAIL, least: 0 }, { to: 35, least: 0.016 }, { to: MIDDLE, least: 0.024 }];
/** Rooms named at a time, so that opening a book need not wait for all of them. */
const NAMED_AT_ONCE = 24;
/** Milliseconds of each frame spent on lines, so a crowded room fills in smoothly instead of stopping the game. */
const EACH_FRAME = 4;
/** What cannot be seen from outside a room at a distance. */
const isHidden = (surface: Surface) => surface.startsWith('wall') || surface.startsWith('desk');

/** The lines of one room, as far as they have been drawn. */
interface Picture {
  ink: InkMesh;
  least: number;
  marks: RoomMarks;
  removed: number;
  /** How many of the room's drawings are in it. */
  shared: number;
  mine: number;
}
interface Shown {
  room: string;
  isolated: boolean;
  mesh: Mesh<BufferGeometry>;
  /** Thinnest line, or 0 for lines as they are. */
  least: number;
  picture: Picture | null;
  /** Takes over once it is finished, when lines must change for a new distance. */
  next: Picture | null;
  /** The last time the player changed rooms that this one was in view. Its place is only right for that. */
  placed: number;
}
interface Around {
  names: string[];
  near: string[];
  /** Close enough to see in through the doors. */
  close: string[];
  far: string[];
}
interface Found {
  n: NearbyRoom;
  room: string;
  least: number;
}
const nowhere = (): Around => ({ names: [], near: [], close: [], far: [] });

const wantedFrom = ({ near, close, far }: Pick<Around, 'near' | 'close' | 'far'>): Wanted => [...[...near, ...close].map((room) => [room, 2] as const), ...far.map((room) => [room, 1] as const)];

/** Rooms close by whose marks are showing. */
const inView = new Set<string>();
const farInView = new Set<string>();
let waiting = 0;
export const marksInView = () => `${countMarks(inView)}, further off: ${countMarks(farInView)}, waiting: ${waiting}`;

const left = ({ picture, next }: Shown) => {
  const target = next ?? picture;
  return target ? target.marks.shared.length - target.shared + target.marks.mine.length - target.mine : 0;
};

/** Brings a room's picture closer to its marks. Stops at `until`, except for the player's own lines, which cannot wait. */
function draw(shown: Shown, until: number) {
  const marks = marksIn(shown.room);
  if (!marks) return;
  const fits = (picture: Picture | null) => picture?.least === shown.least && picture.marks === marks && picture.removed === marks.removed;
  if (fits(shown.picture)) {
    shown.next?.ink.geometry.dispose();
    shown.next = null;
  } else if (!fits(shown.next)) {
    shown.next?.ink.geometry.dispose();
    shown.next = { ink: new InkMesh(), least: shown.least, marks, removed: marks.removed, shared: 0, mine: 0 };
  }
  const target = shown.next ?? shown.picture!;
  const add = (drawing: Drawing, born: number) => {
    const ink = noInk();
    if (!shown.least) addInk(ink, drawing.surface, drawing, shown.isolated, deskLight);
    else if (!isHidden(drawing.surface)) addFarInk(ink, drawing.surface, drawing, shown.isolated, shown.least);
    target.ink.add(ink, born);
  };
  while (target.mine < marks.mine.length) add(marks.mine[target.mine++]!, 0);
  // Lines that take the place of others must not fade, or the wall would blink.
  const replaces = target === shown.next && !!shown.picture?.ink.corners;
  while (target.shared < marks.shared.length && performance.now() < until) add(marks.shared[target.shared++]!, replaces ? 0 : inkClock.value);
  if (target === shown.next && (!replaces || target.shared === marks.shared.length)) {
    shown.picture?.ink.geometry.dispose();
    shown.picture = target;
    shown.next = null;
  }
  shown.mesh.geometry = shown.picture!.ink.geometry;
}

export function Drawings() {
  const group = useMemo(() => new Group(), []);
  // Too small to see. It makes the graphics card get ink ready while the screen is still black, not in the middle of a trip.
  const speck = useMemo(() => {
    const ink = noInk();
    addInk(ink, 'floor', { strokes: [[0, 0]], widths: [[0]] });
    const picture = new InkMesh();
    picture.add(ink);
    const mesh = new Mesh(picture.geometry, inkMaterial);
    mesh.frustumCulled = false;
    return mesh;
  }, []);
  const state = useRef({
    place: '', turn: 0, settled: 0, shown: new Map<string, Shown>(), around: nowhere(), fetched: true,
    /** Where a trip is going. */
    ahead: null as typeof world.ahead, coming: [] as string[],
  });

  useEffect(() => {
    const s = state.current;
    const timer = setInterval(() => {
      void fetchRooms(wantedFrom(s.around)); // in case it failed before
      void refreshRooms(s.around.near, wantedFrom({ ...s.around, near: [] }));
    }, REFRESH_SECONDS * 1000);
    return () => {
      clearInterval(timer);
      for (const each of s.shown.values()) forget(each);
      s.around = nowhere();
      s.coming = [];
      s.turn++;
      s.place = '';
    };
  }, [group]);

  function forget({ room, mesh, picture, next }: Shown) {
    picture?.ink.geometry.dispose();
    next?.ink.geometry.dispose();
    group.remove(mesh);
    state.current.shown.delete(room);
  }
  /** Forgets rooms that are neither in view nor where the player is going. */
  function tidy() {
    const s = state.current;
    const coming = new Set(s.coming);
    for (const each of s.shown.values()) if (each.placed !== s.turn && !coming.has(each.room)) forget(each);
  }

  /**
   * Finds the rooms in view from a place, nearest first. `each` hears of them in groups, and stops the search by returning
   * false. It hears of rooms seen before straight away, so nothing blinks when the player walks into the next one.
   * Going `fast`, those are all there is time for.
   */
  async function lookAround({ origin, steps }: Location, kind: RoomKind, each: (found: Found[], near: string[] | null) => boolean, fast = false): Promise<Around | null> {
    const all = neighbourhood(kind).map((n) => ({ ...n, distance: Math.hypot(n.x, n.y, n.z) }))
      .filter((n) => isNear(n) || n.distance < MIDDLE * reach.detail).sort((a, b) => Number(isNear(b)) - Number(isNear(a)) || a.distance - b.distance);
    const close = all.filter(isNear).length;
    const inside = all.filter((n) => isNear(n) || n.distance < DETAIL).length;
    const places = all.map((n) => ({ floor: steps.floor + n.floor, q: steps.q + n.q, r: steps.r + n.r }));
    const names = namesKnown(origin, places);
    const tell = (which: number[]) => {
      const near = names.slice(0, close);
      const found = which.map((i) => ({ n: all[i]!, room: names[i]!, least: FAR.find(({ to }) => all[i]!.distance < to)!.least }));
      return each(found, near.every((name) => name !== undefined) ? near : null);
    };
    const missing = names.flatMap((name, i) => (name === undefined ? [i] : []));
    if (missing.length < all.length && !tell(names.flatMap((name, i) => (name === undefined ? [] : [i])))) return null;
    if (fast) {
      const known = (from: number, to?: number) => names.slice(from, to).filter((name) => name !== undefined);
      return { names: known(0), near: known(0, close), close: known(close, inside), far: known(inside) };
    }
    for (let from = 0; from < missing.length; from += NAMED_AT_ONCE) {
      const batch = missing.slice(from, from + NAMED_AT_ONCE);
      const found = await roomNames(origin, batch.map((i) => places[i]!));
      batch.forEach((i, k) => (names[i] = found[k]!));
      if (!tell(batch)) return null;
    }
    const known = names as string[];
    return { names: known, near: known.slice(0, close), close: known.slice(close, inside), far: known.slice(inside) };
  }

  function show(room: string, isolated: boolean, least: number): Shown {
    const s = state.current;
    let shown = s.shown.get(room);
    if (!shown) {
      const picture = null;
      shown = { room, isolated, mesh: new Mesh(new InkMesh().geometry, inkMaterial), least, picture, next: null, placed: 0 };
      shown.mesh.visible = false;
      s.shown.set(room, shown);
      group.add(shown.mesh);
    }
    return shown;
  }

  /** Works out which rooms are in view and where to draw them. */
  async function settle(fast: boolean) {
    const s = state.current;
    const turn = ++s.turn;
    s.fetched = false;
    let asked = false;
    const around = await lookAround(currentRoom(), world.walker.kind, (found, near) => {
      if (turn !== s.turn) return false;
      for (const { n, room, least } of found) {
        const shown = show(room, n.isolated, least);
        shown.least = least;
        shown.mesh.position.set(n.x, n.y, n.z);
        shown.mesh.rotation.y = n.sign === 1 ? 0 : Math.PI;
        shown.placed = turn;
      }
      if (near && !asked) {
        asked = true;
        s.around = { ...nowhere(), names: near, near };
        // The rooms passed at the end of a long trip are gone in a moment, so only the last is worth asking for.
        // Walking, the outsides are known already, and the rest shares one request below.
        if (!passing() && near.some((name) => !marksIn(name)?.known)) void fetchRooms(wantedFrom({ ...nowhere(), near }));
      }
      return true;
    }, fast);
    if (!around || turn !== s.turn) return;
    s.around = around;
    s.settled = turn;
    tidy();
  }

  /** Makes ready the rooms where a trip will end. */
  async function prepare({ room, kind }: NonNullable<typeof world.ahead>) {
    const s = state.current;
    const { ahead } = s;
    const coming: string[] = [];
    let asked = false;
    const around = await lookAround(room, kind, (found, near) => {
      if (s.ahead !== ahead) return false;
      for (const each of found) show(each.room, each.n.isolated, each.least);
      coming.push(...found.map((each) => each.room));
      s.coming = coming;
      if (near && !asked) {
        asked = true;
        void fetchRooms(wantedFrom({ ...nowhere(), near }));
      }
      return true;
    });
    if (around && s.ahead === ahead) await fetchRooms(wantedFrom(around));
  }
  const passing = () => !!world.trip && world.trip.stage !== 'direct';

  useFrame(({ clock }) => {
    const s = state.current;
    inkClock.value = clock.elapsedTime + 1;
    if (world.ahead !== s.ahead) {
      s.ahead = world.ahead;
      if (s.ahead) void prepare(s.ahead).catch(console.error);
      else {
        s.coming = [];
        if (s.settled === s.turn) tidy();
      }
    }
    const fast = passing() && world.trip!.speed > 12;
    const { origin, steps } = currentRoom();
    const place = `${fast}${origin.kind}${JSON.stringify('seed' in origin ? origin.seed : origin)}${steps.floor},${steps.q},${steps.r}`;
    if (place !== s.place) {
      s.place = place;
      // Rooms whose new positions are not known yet are hidden below, rather than shown in the wrong place.
      void settle(fast).catch(console.error);
    }
    if (!s.fetched && s.settled === s.turn && !passing()) {
      s.fetched = true;
      void fetchRooms(wantedFrom(s.around));
    }
    if (!isLit()) return;

    const until = performance.now() + EACH_FRAME;
    waiting = 0;
    // Where the player is going comes first, since that is what they will see next.
    for (const room of new Set([...s.coming, ...s.around.names])) {
      const shown = s.shown.get(room);
      if (!shown) continue;
      draw(shown, until);
      waiting += left(shown);
    }
    inView.clear();
    farInView.clear();
    const near = new Set(s.around.near);
    for (const shown of s.shown.values()) {
      const visible = shown.placed === s.turn && !!shown.picture?.ink.corners;
      shown.mesh.visible = visible;
      if (visible) (near.has(shown.room) ? inView : farInView).add(shown.room);
    }
  });

  return <><primitive object={group} /><primitive object={speck} /></>;
}

import type { Camera } from 'three';
import { create } from 'zustand';
import { parseAddress, place, type Location } from '../engine/location.ts';
import { kindOf, randomStart, type RoomKind } from '../engine/rooms.ts';
import { originRoom } from '../engine/location.ts';
import type { Aim } from '../world/aim.ts';
import type { Arrival, Route } from '../world/route.ts';
import { newWalker, type Walker } from '../world/walk.ts';
import { setSound, wake } from './sound.ts';

/** Testing aids: ?debug shows a readout, and &at=F0 R0,0&x=0&z=0&yaw=0&pitch=0 chooses the start. */
export const options = new URLSearchParams(location.search);
export const debug = options.has('debug');

export type Trip =
  | { stage: 'leaving'; route: Route; speed: number }
  | { stage: 'arriving'; route: Route; speed: number; arrival: Arrival }
  /** Straight to somewhere nearby. */
  | { stage: 'direct'; route: Route; speed: number; arrival: Arrival };

/** Changes every frame, so it lives outside React. */
export const world: {
  /** Room the walker's steps are counted from. */
  base: Location;
  walker: Walker;
  yaw: number;
  pitch: number;
  /** Smoothed height of the view, or null to snap to the ground. */
  eye: number | null;
  aim: Aim;
  trip: Trip | null;
  /** Where a trip is going, once known, so its drawings can be made ready on the way. */
  ahead: { room: Location; kind: RoomKind } | null;
  /** How far the on-screen joystick is pushed, from -1 to 1. */
  stick: { forward: number; right: number };
  camera: Camera | null;
} = begin();

function begin() {
  const { floor, q, r } = randomStart();
  const base = (debug && parseAddress(options.get('at') ?? '')) || place(floor, q, r);
  const walker = newWalker(kindOf(originRoom(base.origin)));
  if (debug && options.has('x')) Object.assign(walker, { x: Number(options.get('x')), z: Number(options.get('z')) });
  return {
    base,
    walker,
    yaw: debug ? Number(options.get('yaw') ?? 0) : Math.random() * Math.PI * 2,
    pitch: debug ? Number(options.get('pitch') ?? 0) : 0,
    eye: null,
    aim: null,
    trip: null,
    ahead: null,
    stick: { forward: 0, right: 0 },
    camera: null,
  };
}

/** Moves the player to a room without a journey. */
export function putAt(base: Location, kind: RoomKind) {
  const { origin, steps } = base;
  world.base = { origin, steps };
  world.walker = newWalker(kind);
  world.eye = null;
}

/** The current room, in a form small enough to save. */
export function currentRoom(): Location {
  const { origin, steps } = world.base;
  const walked = world.walker.steps;
  return { origin, steps: { floor: steps.floor + walked.floor, q: steps.q + walked.q, r: steps.r + walked.r } };
}

const putBack = new Set<string>();
/** A searched phrase is only highlighted until its book is put back, or until the player travels to it again. */
const bookId = ({ origin, steps, slot }: Location) => JSON.stringify([origin, steps.floor, steps.q, steps.r, slot]);
export const highlight = {
  shows: (book: Location) => !putBack.has(bookId(book)),
  restore: (book: Location) => void putBack.delete(bookId(book)),
};

/** The door is where the game waits while it is paused. */
export type Screen = { at: 'door' } | { at: 'library' } | { at: 'book'; book: Location } | { at: 'computer'; room: Location } | { at: 'scribe' } | { at: 'travel' };

interface Interface {
  screen: Screen;
  show: (screen: Screen) => void;
  dark: boolean;
  setDark: (dark: boolean) => void;
  /** The device asks for less motion, so fast travel only fades. */
  calm: boolean;
  sound: boolean;
  setSound: (sound: boolean) => void;
  /** Picks out English words on the pages of books. */
  anglishize: boolean;
  setAnglishize: (anglishize: boolean) => void;
  /** Playing with a finger rather than a mouse. */
  touch: boolean;
  setTouch: (touch: boolean) => void;
  /** Why recent drawings are not saved yet, or empty. */
  problem: string;
  setProblem: (problem: string) => void;
}

export const useInterface = create<Interface>((set) => ({
  touch: matchMedia('(hover: none) and (pointer: coarse)').matches,
  setTouch: (touch) => set({ touch }),
  anglishize: false,
  setAnglishize: (anglishize) => set({ anglishize }),
  problem: '',
  setProblem: (problem) => set({ problem }),
  screen: { at: 'library' },
  show: (screen) => set((before) => {
    if (before.screen.at === 'book' && screen.at !== 'book') putBack.add(bookId(before.screen.book));
    return { screen };
  }),
  dark: false,
  setDark: (dark) => set({ dark }),
  calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
  sound: false, // on every visit, until the player turns it on
  setSound: (sound) => {
    set({ sound });
    setSound(sound);
    wake();
  },
}));

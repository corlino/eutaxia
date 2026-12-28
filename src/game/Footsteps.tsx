import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { against, WALL_IN } from '../world/plan.ts';
import { signOf } from '../world/walk.ts';
import { footstep, slideBook, surroundings } from './sound.ts';
import { world } from './state.ts';

/** Metres walked between steps. */
const STRIDE = 1.2;
/** Fast travel sounds like running. Matching steps to its real speed would need over twenty a second. */
const MOST_STEPS_A_SECOND = 4.4;
const ANGLES = [0, 60, 120, 180, 240, 300];

/** Turns movement into sound. */
export function Footsteps() {
  const last = useRef({ x: 0, z: 0, walked: 0, grounded: true, book: -1 });
  useEffect(() => () => surroundings(true), []);
  useFrame((_, seconds) => {
    const { walker: w, trip, aim } = world;
    const l = last.current;
    const sign = signOf(w.kind);
    const inside = ANGLES.every((angle) => against(angle, w.x * sign, w.z * sign).out < WALL_IN + 0.2);
    surroundings(inside);
    const moved = Math.hypot(w.x - l.x, w.z - l.z);
    // `walked` counts toward the next step. A change of room moves the centre, which is not a step.
    if (trip) l.walked += Math.min(trip.speed, MOST_STEPS_A_SECOND * STRIDE) * Math.min(seconds, 0.1);
    else if (moved < 1 && w.grounded) l.walked += moved;
    if (!trip && w.grounded && !l.grounded) {
      footstep(inside, 1.5);
      l.walked = 0;
    } else if (l.walked > STRIDE) {
      // Rooms go by too fast in a trip for each to have its own echo.
      if (trip) footstep(false, 0.85, true);
      else footstep(inside);
      l.walked = 0;
    }
    const book = aim?.kind === 'book' ? aim.slot : -1;
    if (book !== l.book && book >= 0) slideBook();
    Object.assign(l, { x: w.x, z: w.z, grounded: w.grounded, book });
  });
  return null;
}

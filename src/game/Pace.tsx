import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { reach } from '../world/neighbourhood.ts';

/** What to give up, in order, on a computer that cannot keep up: sharpness first, then distant detail. */
const STEPS = [{ dpr: 1, detail: 1 }, { dpr: 1, detail: 0.7 }, { dpr: 0.75, detail: 0.7 }] as const;
const WATCH_SECONDS = 2.5;
const SLOWEST = 1 / 40;

/** Watches the frame rate and draws less if it stays low. It never goes back up, so the picture does not flicker between the two. */
export function Pace({ setSharpness }: { setSharpness: (dpr: number) => void }) {
  const state = useRef({ step: 0, time: 0, frames: 0 });
  useFrame((_, seconds) => {
    const s = state.current;
    // A long gap means the page was hidden or busy loading, not that drawing is slow.
    if (seconds > 0.25 || s.step >= STEPS.length) {
      s.time = s.frames = 0;
      return;
    }
    s.time += seconds;
    s.frames++;
    if (s.time < WATCH_SECONDS) return;
    if (s.time / s.frames > SLOWEST) {
      const { dpr, detail } = STEPS[s.step++]!;
      setSharpness(dpr);
      reach.detail = detail;
    }
    s.time = s.frames = 0;
  });
  return null;
}

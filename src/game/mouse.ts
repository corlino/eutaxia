import { useInterface } from './state.ts';

/** Set when a browser will not capture the mouse. Dragging to look still works there. */
let refused = false;
export const lockRefused = () => refused;
// Older browsers report a refusal only through this event.
document.addEventListener('pointerlockerror', () => (refused = true));

/** Chrome refuses for a moment after Esc, so a quick click on play has to be tried again. */
const AGAIN = 1400;

/** Must be called from a click. */
export async function captureMouse(retry = true) {
  const canvas = document.querySelector('canvas');
  if (!canvas || document.pointerLockElement || useInterface.getState().touch) return;
  try {
    await canvas.requestPointerLock();
    refused = false;
  } catch {
    refused = true;
    if (retry) setTimeout(() => useInterface.getState().screen.at === 'library' && void captureMouse(false), AGAIN);
  }
}

/** Phones have no mouse to give back, and some leave this out entirely. */
export const releaseMouse = () => document.exitPointerLock?.();

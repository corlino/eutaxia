/** Set when a browser will not capture the mouse. Dragging to look still works there. */
let refused = false;
export const lockRefused = () => refused;
// Older browsers report a refusal only through this event.
document.addEventListener('pointerlockerror', () => (refused = true));

/** Must be called from a click. */
export async function captureMouse() {
  const canvas = document.querySelector('canvas');
  if (!canvas || document.pointerLockElement) return;
  try {
    await canvas.requestPointerLock();
    refused = false;
  } catch {
    refused = true;
  }
}

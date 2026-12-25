import { Vector3, type Camera } from 'three';

/** The direction from the eye through a place on the screen, both from -1 to 1. */
export const rayThrough = (camera: Camera, x: number, y: number) => new Vector3(x, y, 0.5).unproject(camera).sub(camera.position).normalize();

/** The same for a mouse or finger, in page pixels. */
export function rayAt(camera: Camera, canvas: Element, x: number, y: number) {
  const box = canvas.getBoundingClientRect();
  return rayThrough(camera, ((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2);
}

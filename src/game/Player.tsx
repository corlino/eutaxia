import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { aimAt } from '../world/aim.ts';
import { STOREY } from '../world/plan.ts';
import { follow, glide, lookAhead, remaining, turnBetween, type Arrival } from '../world/route.ts';
import { EYE_HEIGHT, walk, WALK_SPEED } from '../world/walk.ts';
import { useInterface, world } from './state.ts';
import { finishTrip } from './travel.ts';

const LOOK_SPEED = 0.0022;
/** A finger has less room to move than a mouse. */
const TOUCH_SPEED = 0.0055;
/** Up and down for a wide screen. A tall one sees further up and down, so it is not like looking through a slot. */
const FIELD = 70;
const NARROWEST = 50;
const TALLEST = 88;
const STEEPEST = Math.PI / 2 - 0.05;
/** Fast travel is ten times walking pace, easing in and out. */
const RUSH = WALK_SPEED * 10;
const EASE_IN = 40;
const EASE_OUT = 22;
const KEYS: Record<string, readonly [forward: number, right: number]> = {
  KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0],
  KeyD: [0, 1], ArrowRight: [0, 1], KeyA: [0, -1], ArrowLeft: [0, -1],
};

const turnToward = (from: number, to: number, share: number) => from + turnBetween(from, to) * share;

/** Turns the view to the book, computer or room a trip was for, and hands back control once it is steady. */
function settle({ target }: Arrival, ended: boolean, seconds: number, rate: number) {
  const dx = target.x - world.walker.x;
  const dz = target.z - world.walker.z;
  const share = 1 - Math.exp(-rate * seconds);
  world.yaw = turnToward(world.yaw, Math.atan2(-dx, -dz), share);
  world.pitch += (Math.atan2(target.y - EYE_HEIGHT, Math.hypot(dx, dz)) - world.pitch) * share;
  if (ended && Math.abs(turnBetween(world.yaw, Math.atan2(-dx, -dz))) < 0.004) finishTrip();
}

function travelFrame(seconds: number) {
  const trip = world.trip!;
  const w = world.walker;
  const left = remaining(trip.route, w);
  if (trip.stage === 'direct') {
    const { speed, yaw, ended } = glide(trip.route, w, { speed: trip.speed, yaw: world.yaw }, seconds);
    trip.speed = speed;
    if (left < 1.2) return settle(trip.arrival, ended, seconds, 6);
    world.yaw = yaw;
    world.pitch *= Math.exp(-4 * seconds);
    return;
  }
  trip.speed = Math.min(RUSH, trip.speed + EASE_IN * seconds);
  if (trip.stage === 'arriving') trip.speed = Math.min(trip.speed, Math.sqrt(2 * EASE_OUT * left) + 0.3);
  const ended = follow(trip.route, w, trip.speed * seconds);
  if (trip.stage === 'arriving' && left < 2.5) return settle(trip.arrival, ended, seconds, 9);
  const ahead = lookAhead(trip.route, w, 4);
  if (ahead) world.yaw = turnToward(world.yaw, Math.atan2(-ahead.x, -ahead.z), 1 - Math.exp(-10 * seconds));
  world.pitch *= Math.exp(-4 * seconds);
}

/** Keyboard walking and mouse looking. Works while the mouse is captured, or while dragging. */
export function Player() {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const size = useThree((state) => state.size);
  const active = useInterface((state) => state.screen.at === 'library');
  const held = useRef(new Set<string>());
  const look = useRef(new Vector3());

  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera) || !size.height) return;
    const wide = Math.tan((NARROWEST * Math.PI) / 360) / (size.width / size.height);
    camera.fov = Math.min(TALLEST, Math.max(FIELD, (Math.atan(wide) * 360) / Math.PI));
    camera.updateProjectionMatrix();
    world.camera = camera;
  }, [camera, size]);

  useEffect(() => {
    const keys = held.current;
    if (!active) {
      keys.clear();
      return;
    }
    const down = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code in KEYS || event.code === 'Space') event.preventDefault();
      keys.add(event.code);
    };
    const up = (event: KeyboardEvent) => keys.delete(event.code);
    const forget = () => keys.clear();
    const turn = (x: number, y: number, speed: number) => {
      world.yaw -= x * speed;
      world.pitch = Math.min(STEEPEST, Math.max(-STEEPEST, world.pitch - y * speed));
    };
    // One finger looks around, even while another walks.
    let finger: { id: number; x: number; y: number } | null = null;
    const press = (event: PointerEvent) => {
      if (event.pointerType === 'touch' && !finger) finger = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const drag = (event: PointerEvent) => {
      if (event.pointerId !== finger?.id) return;
      turn(event.clientX - finger.x, event.clientY - finger.y, TOUCH_SPEED);
      finger.x = event.clientX;
      finger.y = event.clientY;
    };
    const lift = (event: PointerEvent) => {
      if (event.pointerId === finger?.id) finger = null;
    };
    const move = (event: MouseEvent) => {
      const dragging = event.buttons === 1 && event.target === canvas;
      if (document.pointerLockElement !== canvas && !dragging) return;
      turn(event.movementX, event.movementY, LOOK_SPEED);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', forget);
    window.addEventListener('mousemove', move);
    canvas.addEventListener('pointerdown', press);
    window.addEventListener('pointermove', drag);
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', forget);
      window.removeEventListener('mousemove', move);
      canvas.removeEventListener('pointerdown', press);
      window.removeEventListener('pointermove', drag);
      window.removeEventListener('pointerup', lift);
      window.removeEventListener('pointercancel', lift);
    };
  }, [active, canvas]);

  useFrame((_, elapsed) => {
    const seconds = Math.min(elapsed, 0.1);
    if (world.trip) {
      travelFrame(seconds);
    } else {
      let forward = 0;
      let right = 0;
      for (const code of held.current) {
        forward += KEYS[code]?.[0] ?? 0;
        right += KEYS[code]?.[1] ?? 0;
      }
      forward = Math.sign(forward);
      right = Math.sign(right);
      if (!forward && !right) ({ forward, right } = world.stick);
      const push = Math.hypot(forward, right);
      const distance = push ? (WALK_SPEED * seconds) / Math.max(1, push) : 0;
      const sin = Math.sin(world.yaw);
      const cos = Math.cos(world.yaw);
      walk(world.walker, (-sin * forward + cos * right) * distance, (-cos * forward - sin * right) * distance, seconds, held.current.has('Space'));
    }

    // Glide over the steps instead of jolting up each one. Floors are included so a change of room is seamless.
    const w = world.walker;
    const base = w.steps.floor * STOREY;
    const height = base + w.y;
    const glide = 1 - Math.exp(-(world.trip ? 25 : 14) * seconds);
    world.eye = world.eye === null || !w.grounded ? height : world.eye + (height - world.eye) * glide;
    camera.position.set(w.x, world.eye - base + EYE_HEIGHT, w.z);
    camera.rotation.set(world.pitch, world.yaw, 0, 'YXZ');
    camera.getWorldDirection(look.current);
    world.aim = world.trip ? null : aimAt(w, camera.position, look.current);
  });

  return null;
}

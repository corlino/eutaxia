import { useFrame } from '@react-three/fiber';
import { useState } from 'react';
import { BufferAttribute, BufferGeometry, Points } from 'three';
import { SPACING, STOREY } from '../world/plan.ts';
import { dustMaterial } from './paint.ts';
import { world } from './state.ts';

/**
 * Dust fills a block that repeats exactly from room to room, so it does not jump when the player's
 * room changes and everything is measured from a new middle.
 */
const BLOCK = [SPACING / 2, STOREY, (SPACING * Math.sqrt(3)) / 4] as const;
const COPIES = [2, 3, 2] as const;
const IN_A_BLOCK = 600;

function specks() {
  const positions: number[] = [];
  const seeds: number[] = [];
  const block = Array.from({ length: IN_A_BLOCK }, () => [Math.random(), Math.random(), Math.random(), Math.random()] as const);
  for (let i = 0; i < COPIES[0]; i++) for (let j = 0; j < COPIES[1]; j++) for (let k = 0; k < COPIES[2]; k++) for (const [x, y, z, seed] of block) {
    positions.push((i + x) * BLOCK[0], (j + y) * BLOCK[1], (k + z) * BLOCK[2]);
    seeds.push(seed);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('seed', new BufferAttribute(new Float32Array(seeds), 1));
  const points = new Points(geometry, dustMaterial(COPIES.map((copies, i) => copies * BLOCK[i]!) as [number, number, number]));
  points.frustumCulled = false; // always around the player
  points.renderOrder = 2;
  return points;
}

/** Fine dust drifting in the air around the player. */
export function Dust() {
  const [points] = useState(specks);
  useFrame(({ gl, clock }, seconds) => {
    const { time, tall, there } = points.material.uniforms as Record<'time' | 'tall' | 'there', { value: number }>;
    time.value = clock.elapsedTime;
    tall.value = gl.domElement.height;
    // In fast travel it would only flicker past.
    there.value += ((world.trip ? 0 : 1) - there.value) * (1 - Math.exp(-3 * Math.min(seconds, 0.1)));
    points.visible = there.value > 0.01;
  });
  return <primitive object={points} />;
}

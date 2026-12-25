import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { BufferAttribute, BufferGeometry, Frustum, InstancedMesh, Matrix4, Sphere, Vector3, type ShaderMaterial } from 'three';
import { LEVELS, PARTS } from '../world/parts.ts';
import { DETAIL, MIDDLE, neighbourhood, reach, VIEW, type NearbyRoom } from '../world/neighbourhood.ts';
import { at, CORE, LANTERN } from '../world/plan.ts';
import type { Level, Solids } from '../world/solids.ts';
import { halo, loadLight, paint, setLights } from './paint.ts';
import { useInterface, world } from './state.ts';

function toGeometry(solids: Solids, baked: Uint8Array) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(solids.positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(Int8Array.from(solids.normals, (n) => Math.round(n * 127)), 3, true));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(solids.uvs), 2));
  geometry.setAttribute('material', new BufferAttribute(new Uint8Array(solids.materials), 1));
  geometry.setAttribute('baked', new BufferAttribute(baked, 3, true));
  setLights(geometry, solids.lights);
  geometry.setIndex(solids.index);
  return geometry;
}

/** One soft disc for each lamp in a room. */
function haloGeometry() {
  const lamps: [number, number, number, number][] = [[0, (CORE.low + CORE.high) / 2, 0, 1.7]];
  for (let angle = 0; angle < 360; angle += 60) for (const side of [-1, 1]) {
    const [x, z] = at(angle, LANTERN.out, side * LANTERN.along);
    lamps.push([x, (LANTERN.low + LANTERN.high) / 2, z, 0.75]);
  }
  const positions: number[] = [];
  const corners: number[] = [];
  const sizes: number[] = [];
  const index: number[] = [];
  for (const [x, y, z, size] of lamps) {
    const base = sizes.length;
    for (const corner of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      positions.push(x, y, z);
      corners.push(...corner);
      sizes.push(size);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('corner', new BufferAttribute(new Float32Array(corners), 2));
  geometry.setAttribute('size', new BufferAttribute(new Float32Array(sizes), 1));
  geometry.setIndex(index);
  return geometry;
}

/** Which rooms have each part, in the order of PARTS. */
const BELONGS: ((room: NearbyRoom) => boolean)[] = [() => true, (room) => !room.isolated, (room) => room.isolated, (room) => !room.isolated && room.sign === 1];
const MOST_ROOMS = 1500;

interface Layer {
  mesh: InstancedMesh;
  belongs: (room: NearbyRoom) => boolean;
  /** The one distance it is drawn at, or null for all. */
  level: Level | null;
}

function build(corners: Uint8Array): Layer[] {
  const material = paint('SCENERY');
  const layer = (geometry: BufferGeometry, look: ShaderMaterial, belongs: Layer['belongs'], level: Level | null): Layer => {
    const mesh = new InstancedMesh(geometry, look, MOST_ROOMS);
    mesh.frustumCulled = false; // rooms are culled one by one below
    mesh.count = 0;
    return { mesh, belongs, level };
  };
  let from = 0;
  const layers = PARTS.flatMap(({ build: shape }, part) => LEVELS.map((level) => {
    const solids = shape(level);
    const baked = corners.slice(from, (from += solids.corners * 3));
    return layer(toGeometry(solids, baked), material, BELONGS[part]!, level);
  }));
  if (from !== corners.length) throw new Error('The saved light does not match the building. Run: npm run light');
  const glow = layer(haloGeometry(), halo(), () => true, null);
  glow.mesh.renderOrder = 1;
  return [...layers, glow];
}

/** Draws every room in view, with the current one always at the origin. */
export function Library() {
  const camera = useThree((state) => state.camera);
  const [layers, setLayers] = useState<Layer[]>([]);
  useEffect(() => {
    let current = true;
    let mine: Layer[] = [];
    loadLight().then(({ corners }) => {
      if (current) setLayers((mine = build(corners)));
    }).catch((error: unknown) => {
      console.error(error);
      useInterface.getState().setProblem('The library could not load. Reload the page to try again.');
    });
    return () => {
      current = false;
      for (const { mesh } of mine) {
        mesh.geometry.dispose();
        (mesh.material as ShaderMaterial).dispose();
        mesh.dispose();
      }
    };
  }, []);

  const scratch = useMemo(() => ({ frustum: new Frustum(), matrix: new Matrix4(), sphere: new Sphere(new Vector3(), 15.5) }), []);

  // Runs after the player has moved the camera, so a change of room never shows a mismatched frame.
  useFrame(() => {
    const { frustum, matrix, sphere } = scratch;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { mesh } of layers) mesh.count = 0;
    for (const room of neighbourhood(world.walker.kind)) {
      sphere.center.set(room.x, room.y + 2, room.z);
      const distance = sphere.center.distanceTo(camera.position);
      if (distance > VIEW + sphere.radius || !frustum.intersectsSphere(sphere)) continue;
      const here = distance < DETAIL * reach.detail ? 0 : distance < MIDDLE * reach.detail ? 1 : 2;
      matrix.makeScale(room.sign, 1, room.sign).setPosition(room.x, room.y, room.z);
      for (const { mesh, belongs, level } of layers) {
        if ((level === null || level === here) && belongs(room)) mesh.setMatrixAt(mesh.count++, matrix);
      }
    }
    for (const { mesh } of layers) mesh.instanceMatrix.needsUpdate = true;
  });

  return <>{layers.map(({ mesh }) => <primitive key={mesh.uuid} object={mesh} />)}</>;
}

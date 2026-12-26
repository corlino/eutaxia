import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh,
  RedFormat, Sphere, UnsignedByteType, Vector2, Vector3,
} from 'three';
import { BOOKS_PER_ROOM } from '../engine/constants.ts';
import { lightOnShelf } from '../world/lightmap.ts';
import { DETAIL, neighbourhood, reach } from '../world/neighbourhood.ts';
import { roomBooks } from '../world/parts.ts';
import { at, BOOK, bookPlace } from '../world/plan.ts';
import { signOf } from '../world/walk.ts';
import { library } from '../worker/library.ts';
import { paint, PALETTE, setLights } from './paint.ts';
import { SpineTitles } from './spines.ts';
import { currentRoom, world } from './state.ts';

/** Rooms whose cloths are remembered. Row 0 is a stand-in shown until the real ones arrive. */
const ROWS = 192;
const BATCH = 10;

/** Cloth numbers for each remembered room, one row per room, read directly by the shader. */
class ClothStore {
  private data = new Uint8Array(BOOKS_PER_ROOM * ROWS);
  readonly texture = new DataTexture(this.data, BOOKS_PER_ROOM, ROWS, RedFormat, UnsignedByteType);
  private rows = new Map<string, number>();
  private asked = new Set<string>();
  private origin = '';
  private turn = 0;

  constructor() {
    this.texture.unpackAlignment = 1;
    for (let i = 0; i < BOOKS_PER_ROOM; i++) this.data[i] = [0, 1, 0, 2, 0, 1, 0, 0, 2, 1][(i * 7 + (i >> 5) * 3) % 10]!;
    this.texture.needsUpdate = true;
  }

  row(floor: number, q: number, r: number) {
    return this.rows.get(`${floor},${q},${r}`) ?? 0;
  }

  cloth(floor: number, q: number, r: number, slot: number) {
    return this.data[this.row(floor, q, r) * BOOKS_PER_ROOM + slot]!;
  }

  /** Fetches rooms not yet known, nearest first. */
  async want(rooms: { floor: number; q: number; r: number }[]) {
    const here = currentRoom();
    const origin = JSON.stringify(here.origin);
    if (origin !== this.origin) {
      this.origin = origin;
      this.rows.clear();
      this.asked.clear();
    }
    const turn = ++this.turn;
    const missing = rooms.filter((room) => !this.asked.has(`${room.floor},${room.q},${room.r}`));
    for (let i = 0; i < missing.length; i += BATCH) {
      if (turn !== this.turn) return; // the player has moved on, and a newer call has taken over
      const batch = missing.slice(i, i + BATCH);
      const ids = batch.map((room) => `${room.floor},${room.q},${room.r}`);
      ids.forEach((id) => this.asked.add(id));
      try {
        const cloths = await library.cloths({ origin: here.origin, steps: { floor: 0, q: 0, r: 0 } }, batch);
        if (origin !== this.origin) return;
        cloths.forEach((cloth, n) => this.keep(ids[n]!, cloth));
        this.texture.needsUpdate = true;
      } catch (error) {
        ids.forEach((id) => this.asked.delete(id));
        console.error(error);
        return;
      }
    }
  }

  private keep(id: string, cloth: Uint8Array) {
    let row = this.rows.size + 1;
    if (row >= ROWS) {
      const [oldest, freed] = this.rows.entries().next().value!;
      this.rows.delete(oldest);
      this.asked.delete(oldest);
      row = freed;
    }
    this.rows.set(id, row);
    this.data.set(cloth, row * BOOKS_PER_ROOM);
  }
}

/** Real books in every nearby room, in one draw call, and the one sliding out toward the player. */
export function Books() {
  const camera = useThree((state) => state.camera);
  const kit = useMemo(() => {
    const books = roomBooks();
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(books.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(books.normals), 3));
    geometry.setAttribute('slot', new BufferAttribute(new Float32Array(books.slots), 1));
    geometry.setAttribute('spine', new BufferAttribute(new Float32Array(books.spines), 2));
    geometry.setIndex(books.index);
    setLights(geometry, books.lights);
    const most = 100;
    const rows = new InstancedBufferAttribute(new Float32Array(most), 1);
    geometry.setAttribute('row', rows);
    const titled = new InstancedBufferAttribute(new Float32Array(most), 1);
    geometry.setAttribute('titled', titled);
    const store = new ClothStore();
    const spines = new SpineTitles();
    const text = { titles: { value: spines.texture }, letters: { value: spines.letters } };
    const mesh = new InstancedMesh(geometry, paint('BOOKS', { cloths: { value: store.texture }, ...text }), most);
    mesh.frustumCulled = false;
    mesh.count = 0;
    const one = { value: new Color() };
    const oneLight = { value: new Vector2() };
    const oneSlot = { value: 0 };
    const box = new BoxGeometry(BOOK.width - 0.004, BOOK.height, BOOK.depth);
    setLights(box, new Float32Array(box.getAttribute('position').count * 2));
    const pulled = new Mesh(box, paint('ONE_BOOK', { one, oneLight, oneSlot, ...text }));
    pulled.visible = false;
    return { mesh, rows, titled, store, spines, most, pulled, one, oneLight, oneSlot };
  }, []);
  useEffect(() => () => {
    kit.mesh.geometry.dispose();
    kit.mesh.material.dispose();
    kit.mesh.dispose();
    kit.pulled.geometry.dispose();
    kit.pulled.material.dispose();
    kit.store.texture.dispose();
    kit.spines.dispose();
  }, [kit]);

  const scratch = useMemo(() => ({ frustum: new Frustum(), matrix: new Matrix4(), sphere: new Sphere(new Vector3(), 7) }), []);
  const last = useRef({ room: '', slot: -1, out: 0 });

  useFrame((_, elapsed) => {
    const { walker, base } = world;
    const { mesh, rows, titled, store, spines, most, pulled, one, oneLight, oneSlot } = kit;
    const here = currentRoom().steps;
    const room = `${here.floor},${here.q},${here.r},${base.origin.kind},${'seed' in base.origin ? base.origin.seed.join() : ''}`;
    // During fast travel rooms pass too quickly to be worth fetching.
    const settled = !world.trip || world.trip.stage === 'direct' || world.trip.speed < 12;
    if (settled && room !== last.current.room) {
      last.current.room = room;
      const near = neighbourhood(walker.kind)
        .map((n) => ({ floor: here.floor + n.floor, q: here.q + n.q, r: here.r + n.r, distance: Math.hypot(n.x, n.y, n.z) }))
        .filter((n) => n.distance < DETAIL + 2)
        .sort((a, b) => a.distance - b.distance);
      void store.want(near.map(({ floor, q, r }) => ({ floor, q, r })));
    }

    spines.update(room, { origin: base.origin, steps: here }, camera, signOf(walker.kind), elapsed, !world.trip);

    const { frustum, matrix, sphere } = scratch;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    mesh.count = 0;
    for (const n of neighbourhood(walker.kind)) {
      sphere.center.set(n.x, n.y + 2, n.z);
      if (mesh.count >= most || sphere.center.distanceTo(camera.position) >= DETAIL * reach.detail || !frustum.intersectsSphere(sphere)) continue;
      rows.setX(mesh.count, store.row(here.floor + n.floor, here.q + n.q, here.r + n.r));
      titled.setX(mesh.count, n.floor || n.q || n.r ? 0 : 1);
      mesh.setMatrixAt(mesh.count++, matrix.makeScale(n.sign, 1, n.sign).setPosition(n.x, n.y, n.z));
    }
    mesh.instanceMatrix.needsUpdate = true;
    rows.needsUpdate = true;
    titled.needsUpdate = true;

    // The aimed book slides out a little.
    const slot = world.aim?.kind === 'book' ? world.aim.slot : -1;
    const state = last.current;
    if (slot !== state.slot) {
      state.slot = slot;
      state.out = 0;
    }
    pulled.visible = slot >= 0;
    if (slot < 0) return;
    state.out += (0.055 - state.out) * (1 - Math.exp(-14 * Math.min(elapsed, 0.1)));
    const { angle, along, bottom } = bookPlace(slot);
    const sign = signOf(walker.kind);
    const [x, z] = at(angle, BOOK.face - BOOK.depth / 2 + state.out, along);
    pulled.position.set(x * sign, bottom + BOOK.height / 2, z * sign);
    const [nx, nz] = at(angle, 1, 0);
    pulled.rotation.y = Math.atan2(nx * sign, nz * sign);
    one.value.copy(PALETTE[store.cloth(here.floor, here.q, here.r, slot)]!);
    oneSlot.value = slot;
    oneLight.value.set(...lightOnShelf(along, bottom + BOOK.height / 2));
  });

  return (
    <>
      <primitive object={kit.mesh} />
      <primitive object={kit.pulled} />
    </>
  );
}

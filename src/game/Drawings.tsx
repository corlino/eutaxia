import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three';
import { neighbourhood } from '../world/neighbourhood.ts';
import { addInk, noInk, type Ink } from '../world/strokes.ts';
import { countMarks, marksIn, refresh, REFRESH_SECONDS, roomNames } from './marks.ts';
import { deskLight } from './deskLight.ts';
import { inkMaterial, isLit, setLights } from './paint.ts';
import { currentRoom, world } from './state.ts';

/** This room, the ones across its bridges, and the ones directly above and below. */
const NEAR = 22;

export function fillInk(geometry: BufferGeometry, ink: Ink) {
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(ink.positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(ink.normals), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(ink.colors), 3));
  geometry.setAttribute('baked', new BufferAttribute(new Float32Array(ink.baked), 3));
  setLights(geometry, ink.lights);
  geometry.computeBoundingSphere();
}

interface Shown {
  room: string;
  isolated: boolean;
  mesh: Mesh<BufferGeometry>;
  version: number;
}

/** Rooms whose marks are on screen now. */
const inView = new Set<string>();
export const marksInView = () => countMarks(inView);

export function Drawings() {
  const group = useMemo(() => new Group(), []);
  const state = useRef({ place: '', turn: 0, shown: new Map<string, Shown>(), rooms: [] as string[] });

  useEffect(() => {
    const { shown, rooms } = state.current;
    const timer = setInterval(() => {
      void refresh(state.current.rooms, true);
    }, REFRESH_SECONDS * 1000);
    return () => {
      clearInterval(timer);
      for (const { mesh } of shown.values()) mesh.geometry.dispose();
      shown.clear();
      rooms.length = 0;
      group.clear();
    };
  }, [group]);

  /** Works out which rooms are near, where to draw them, and fetches their marks. */
  async function settle() {
    const s = state.current;
    const turn = ++s.turn;
    const { origin, steps } = currentRoom();
    const near = neighbourhood(world.walker.kind).filter((n) => Math.hypot(n.x, n.y, n.z) < NEAR && (n.floor === 0 || (Math.abs(n.floor) === 1 && n.x === 0 && n.z === 0)));
    const names = await roomNames(origin, near.map((n) => ({ floor: steps.floor + n.floor, q: steps.q + n.q, r: steps.r + n.r })));
    if (turn !== s.turn) return;
    s.rooms = names;
    for (const [room, { mesh }] of s.shown) {
      if (names.includes(room)) continue;
      mesh.geometry.dispose();
      group.remove(mesh);
      s.shown.delete(room);
    }
    near.forEach((n, i) => {
      const room = names[i]!;
      let shown = s.shown.get(room);
      if (!shown) {
        shown = { room, isolated: n.isolated, mesh: new Mesh(new BufferGeometry(), inkMaterial), version: -1 };
        shown.mesh.visible = false;
        s.shown.set(room, shown);
        group.add(shown.mesh);
      }
      shown.mesh.position.set(n.x, n.y, n.z);
      shown.mesh.rotation.y = n.sign === 1 ? 0 : Math.PI;
    });
    void refresh(names, false);
  }

  useFrame(() => {
    const s = state.current;
    if (world.trip && world.trip.stage !== 'direct' && world.trip.speed > 12) {
      // Too fast to keep up with, and marks from the last room must not follow the player.
      for (const { mesh } of s.shown.values()) mesh.visible = false;
      s.place = '';
      return;
    }
    const { origin, steps } = currentRoom();
    const place = `${origin.kind}${JSON.stringify('seed' in origin ? origin.seed : origin)}${steps.floor},${steps.q},${steps.r}`;
    if (place !== s.place) {
      s.place = place;
      // Until the new positions are known, hide everything rather than show it in the wrong room.
      for (const { mesh } of s.shown.values()) mesh.visible = false;
      void settle().catch(console.error);
      return;
    }
    if (!isLit()) return;
    inView.clear();
    for (const shown of s.shown.values()) {
      const marks = marksIn(shown.room);
      if (marks && marks.version !== shown.version) {
        shown.version = marks.version;
        const ink = noInk();
        // Oldest first, so later marks lie on top. Marks not saved yet have negative numbers and come last.
        const order = [...marks.drawings.values()].sort((a, b) => (a.id > 0 ? a.id : 1e15 - a.id) - (b.id > 0 ? b.id : 1e15 - b.id));
        for (const { surface, strokes } of order) addInk(ink, surface, strokes, shown.isolated, deskLight);
        shown.mesh.geometry.dispose();
        shown.mesh.geometry = new BufferGeometry();
        fillInk(shown.mesh.geometry, ink);
      }
      shown.mesh.visible = shown.version > 0;
      if (shown.mesh.visible) inView.add(shown.room);
    }
  });

  return <primitive object={group} />;
}

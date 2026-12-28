import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Surface } from '../../server/shared.ts';
import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three';
import { DETAIL, MIDDLE, neighbourhood, reach, type NearbyRoom } from '../world/neighbourhood.ts';
import { addFarInk, addInk, noInk, type Ink } from '../world/strokes.ts';
import { countMarks, marksIn, refresh, REFRESH_SECONDS, roomNames, survey } from './marks.ts';
import { deskLight } from './deskLight.ts';
import { inkMaterial, isLit, setLights } from './paint.ts';
import { currentRoom, world } from './state.ts';

/** This room, the ones across its bridges, and the ones directly above and below: where new marks are looked for most often. */
const isNear = (n: NearbyRoom) => Math.hypot(n.x, n.y, n.z) < 22 && (n.floor === 0 || (Math.abs(n.floor) === 1 && n.x === 0 && n.z === 0));
/** Thinnest line, in metres, for rooms this far away: about half a dot on a screen. Closer rooms show lines as they are. */
const FAR = [{ to: DETAIL, least: 0 }, { to: 35, least: 0.016 }, { to: MIDDLE, least: 0.024 }];
/** Rooms named at a time, so that opening a book need not wait for all of them. */
const NAMED_AT_ONCE = 24;
/** What cannot be seen from outside a room at a distance. */
const isHidden = (surface: Surface) => surface.startsWith('wall') || surface.startsWith('desk');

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
  /** Thinnest line, or 0 for lines as they are. */
  least: number;
  version: number;
  /** The last time the player changed rooms that this one was in view. Its place is only right for that. */
  placed: number;
}

/** Rooms close by whose marks are showing. */
const inView = new Set<string>();
const farInView = new Set<string>();
export const marksInView = () => `${countMarks(inView)}, further off: ${countMarks(farInView)}`;

export function Drawings() {
  const group = useMemo(() => new Group(), []);
  const state = useRef({ place: '', turn: 0, shown: new Map<string, Shown>(), rooms: [] as string[], far: [] as string[] });

  useEffect(() => {
    const { shown } = state.current;
    const timer = setInterval(() => {
      const s = state.current;
      const { turn } = s;
      void refresh(s.rooms, true);
      void survey(s.far, true, () => turn === s.turn);
    }, REFRESH_SECONDS * 1000);
    return () => {
      clearInterval(timer);
      for (const { mesh } of shown.values()) mesh.geometry.dispose();
      shown.clear();
      state.current.rooms = state.current.far = [];
      state.current.turn++;
      group.clear();
    };
  }, [group]);

  /** Works out which rooms are in view, where to draw them, and fetches their marks. */
  async function settle() {
    const s = state.current;
    const turn = ++s.turn;
    const { origin, steps } = currentRoom();
    const all = neighbourhood(world.walker.kind).map((n) => ({ ...n, distance: Math.hypot(n.x, n.y, n.z) }))
      .filter((n) => isNear(n) || n.distance < MIDDLE * reach.detail).sort((a, b) => Number(isNear(b)) - Number(isNear(a)) || a.distance - b.distance);
    const close = all.filter(isNear).length;
    const names: string[] = [];
    for (let from = 0; from < all.length; from += from ? NAMED_AT_ONCE : close) {
      const batch = all.slice(from, from ? from + NAMED_AT_ONCE : close);
      const found = await roomNames(origin, batch.map((n) => ({ floor: steps.floor + n.floor, q: steps.q + n.q, r: steps.r + n.r })));
      if (turn !== s.turn) return;
      batch.forEach((n, i) => {
        const room = found[i]!;
        const { least } = FAR.find(({ to }) => n.distance < to)!;
        let shown = s.shown.get(room);
        if (!shown) {
          shown = { room, isolated: n.isolated, mesh: new Mesh(new BufferGeometry(), inkMaterial), least, version: -1, placed: turn };
          s.shown.set(room, shown);
          group.add(shown.mesh);
        }
        if (shown.least !== least) Object.assign(shown, { least, version: -1 });
        shown.mesh.visible = false; // until the next frame, which knows whether there is anything to show
        shown.mesh.position.set(n.x, n.y, n.z);
        shown.mesh.rotation.y = n.sign === 1 ? 0 : Math.PI;
        shown.placed = turn;
      });
      names.push(...found);
      if (from) continue;
      s.rooms = names.slice();
      void refresh(s.rooms, false);
    }
    s.far = names.slice(close);
    for (const [room, { mesh, placed }] of s.shown) {
      if (placed === turn) continue;
      mesh.geometry.dispose();
      group.remove(mesh);
      s.shown.delete(room);
    }
    await survey(s.far, false, () => turn === s.turn);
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
    farInView.clear();
    let busy = false;
    for (const shown of s.shown.values()) {
      if (shown.placed !== s.turn) continue;
      const marks = marksIn(shown.room);
      const near = s.rooms.includes(shown.room);
      // Other rooms are drawn one a frame, so a crowd of them never makes the game stutter. Until its turn, each keeps the lines it had.
      if (marks && marks.version !== shown.version && (near || !busy)) {
        busy ||= !near && marks.drawings.size > 0;
        shown.version = marks.version;
        const ink = noInk();
        // Oldest first, so later marks lie on top. Marks not saved yet have negative numbers and come last.
        const order = [...marks.drawings.values()].sort((a, b) => (a.id > 0 ? a.id : 1e15 - a.id) - (b.id > 0 ? b.id : 1e15 - b.id));
        for (const drawing of order) {
          if (!shown.least) addInk(ink, drawing.surface, drawing, shown.isolated, deskLight);
          else if (!isHidden(drawing.surface)) addFarInk(ink, drawing.surface, drawing, shown.isolated, shown.least);
        }
        shown.mesh.geometry.dispose();
        shown.mesh.geometry = new BufferGeometry();
        fillInk(shown.mesh.geometry, ink);
      }
      shown.mesh.visible = (shown.mesh.geometry.getAttribute('position')?.count ?? 0) > 0;
      if (shown.mesh.visible) (near ? inView : farInView).add(shown.room);
    }
  });

  return <primitive object={group} />;
}

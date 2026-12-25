import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { BufferGeometry, Group, Mesh, Vector3 } from 'three';
import type { Surface } from '../../server/shared.ts';
import { facingOf, kindAfter, typeOf } from '../engine/rooms.ts';
import { offset } from '../world/neighbourhood.ts';
import { addInk, noInk, simplify, toUnits } from '../world/strokes.ts';
import { isWall, spotAt, type Spot } from '../world/surfaces.ts';
import { trace, type Touch } from '../world/trace.ts';
import { fillInk } from './Drawings.tsx';
import { addMine, roomNames } from './marks.ts';
import { captureMouse, releaseMouse } from './mouse.ts';
import { inkMaterial } from './paint.ts';
import { rayAt } from './ray.ts';
import { scratch } from './sound.ts';
import { currentRoom, useInterface, world } from './state.ts';

/** Shortest distance between points while drawing, in units of 2 mm. */
const SPARE = 3;

/** What has been drawn in one room since the player started. A line can cross into the next. */
interface Piece {
  mesh: Mesh<BufferGeometry>;
  isolated: boolean;
  name: Promise<string>;
  strokes: Map<Surface, number[][]>;
  changed: boolean;
}

/**
 * Press E facing a surface to stand still and draw with the mouse. Lines carry on round corners and
 * over edges onto whatever else can be drawn on. Pressing E again, Esc or
 * Done finishes, which saves the marks for good.
 */
export function Scribe() {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const screen = useInterface((state) => state.screen);
  const show = useInterface((state) => state.show);
  const fresh = useMemo(() => new Group(), []);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.code !== 'KeyE' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (screen.at === 'scribe') {
        show({ at: 'library' });
        void captureMouse();
        return;
      }
      if (screen.at !== 'library') return;
      if (!spotAt(world.walker, camera.position, camera.getWorldDirection(new Vector3()))) return;
      show({ at: 'scribe' });
      releaseMouse();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [camera, screen, show]);

  useEffect(() => {
    if (screen.at !== 'scribe') return;
    const { origin, steps } = currentRoom();
    const { kind } = world.walker;
    const pieces = new Map<string, Piece>();
    let current: { stroke: number[]; last: [number, number] } | null = null;
    let before: Touch | null = null;
    /** The finger or mouse that is drawing. Any others are ignored. */
    let pen: number | null = null;

    const nameOf = ({ floor, q, r }: Spot['room']) => roomNames(origin, [{ floor: steps.floor + floor, q: steps.q + q, r: steps.r + r }]).then(([name]) => name!);
    const pieceFor = ({ room }: Spot): Piece => {
      const id = `${room.floor},${room.q},${room.r}`;
      const known = pieces.get(id);
      if (known) return known;
      const mesh = new Mesh(new BufferGeometry(), inkMaterial);
      mesh.frustumCulled = false;
      const centre = offset(room.floor, room.q, room.r);
      mesh.position.set(centre.x, centre.y, centre.z);
      const there = kindAfter(kind, room.floor, room.q, room.r);
      mesh.rotation.y = facingOf(there) === '+' ? 0 : Math.PI;
      const name = nameOf(room);
      name.catch(() => {}); // reported when saving
      const piece = { mesh, isolated: typeOf(there) === 'isolated', name, strokes: new Map(), changed: true };
      pieces.set(id, piece);
      fresh.add(mesh);
      return piece;
    };

    const pick = (x: number, y: number) => {
      return spotAt(world.walker, camera.position, rayAt(camera, canvas, x, y), true);
    };
    const lift = () => {
      // Lines end exactly where the mouse left the surface.
      if (current) {
        const { stroke, last } = current;
        if (stroke.at(-2) !== last[0] || stroke.at(-1) !== last[1]) stroke.push(...last);
      }
      current = null;
    };
    const join = (spot: Spot) => {
      const at: [number, number] = [toUnits(spot.u), toUnits(spot.v)];
      const piece = pieceFor(spot);
      piece.changed = true;
      if (!current) {
        const stroke = [...at];
        const list = piece.strokes.get(spot.surface);
        if (list) list.push(stroke);
        else piece.strokes.set(spot.surface, [stroke]);
        current = { stroke, last: at };
        return;
      }
      const { stroke } = current;
      current.last = at;
      if (Math.hypot(at[0] - stroke.at(-2)!, at[1] - stroke.at(-1)!) >= SPARE) stroke.push(...at);
    };
    const redraw = () => {
      for (const piece of pieces.values()) {
        if (!piece.changed) continue;
        piece.changed = false;
        const ink = noInk();
        for (const [surface, strokes] of piece.strokes) addInk(ink, surface, strokes, piece.isolated);
        piece.mesh.geometry.dispose();
        piece.mesh.geometry = new BufferGeometry();
        fillInk(piece.mesh.geometry, ink);
      }
    };

    const down = (event: PointerEvent) => {
      if (event.button !== 0 || pen !== null) return;
      pen = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
      const { clientX: x, clientY: y } = event;
      before = { x, y, spot: pick(x, y) };
      if (before.spot) join(before.spot);
      redraw();
    };
    const move = (event: PointerEvent) => {
      if (!before || event.pointerId !== pen || !(event.buttons & 1)) return;
      const between = event.getCoalescedEvents?.() ?? [];
      for (const { clientX: x, clientY: y } of between.length ? between : [event]) {
        const next: Touch = { x, y, spot: pick(x, y) };
        if (next.spot) scratch(Math.hypot(x - before.x, y - before.y) * (between.length || 1), isWall(next.spot.surface));
        trace(before, next, pick, join, lift);
        before = next;
      }
      redraw();
    };
    const up = (event?: PointerEvent) => {
      if (event && event.pointerId !== pen) return;
      lift();
      before = null;
      pen = null;
    };

    let saved = false;
    const save = () => {
      if (saved) return;
      saved = true;
      up();
      for (const { mesh, name, strokes } of pieces.values()) {
        const remove = () => {
          fresh.remove(mesh);
          mesh.geometry.dispose();
        };
        void name.then((room) => {
          for (const [surface, list] of strokes) addMine(room, surface, list.map(simplify));
          remove();
        }, (error) => {
          console.error(error);
          useInterface.getState().setProblem('Your drawing could not be saved.');
          remove();
        });
      }
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    window.addEventListener('pagehide', save);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [camera, canvas, fresh, screen]);

  return <primitive object={fresh} />;
}

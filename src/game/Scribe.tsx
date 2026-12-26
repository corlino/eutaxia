import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { BufferGeometry, Group, Mesh, Vector3 } from 'three';
import type { Surface } from '../../server/shared.ts';
import { facingOf, kindAfter, typeOf } from '../engine/rooms.ts';
import { offset } from '../world/neighbourhood.ts';
import { bend, finish, liftNib, moveNib, pressNib, taper, type Nib, type Placed, type Press } from '../world/nib.ts';
import { addInk, noInk, simplify, toUnits, type Lines } from '../world/strokes.ts';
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

type Mark = Pick<Placed, 'travelled' | 'width'>;

/** What has been drawn in one room since the player started. A line can cross into the next. */
interface Piece {
  mesh: Mesh<BufferGeometry>;
  isolated: boolean;
  name: Promise<string>;
  lines: Map<Surface, Required<Lines>>;
  changed: boolean;
}

/**
 * Press E facing a surface to stand still and draw with the mouse. Lines carry on round corners and
 * over edges onto whatever else can be drawn on. Pressing E again, Esc or
 * the check mark finishes, which saves the marks for good.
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
    let current: { stroke: number[]; widths: number[]; last: [number, number]; mark: Mark } | null = null;
    /** Where the line has got to, which follows a little behind the hand. */
    let before: { touch: Touch; mark: Mark; nib: Nib } | null = null;
    /** Every point since the mouse went down, across all surfaces, so the end can taper once it is known. */
    let line: Placed[] = [];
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
      const piece = { mesh, isolated: typeOf(there) === 'isolated', name, lines: new Map(), changed: true };
      pieces.set(id, piece);
      fresh.add(mesh);
      return piece;
    };

    const pick = (x: number, y: number) => {
      return spotAt(world.walker, camera.position, rayAt(camera, canvas, x, y), true);
    };
    const add = (u: number, v: number) => {
      const { stroke, widths, mark } = current!;
      line.push({ ...mark, widths, index: widths.length });
      widths.push(Math.round(mark.width * taper(mark.travelled)));
      stroke.push(u, v);
    };
    const lift = () => {
      // Lines end exactly where the mouse left the surface.
      if (current) {
        const { stroke, last } = current;
        if (stroke.at(-2) !== last[0] || stroke.at(-1) !== last[1]) add(...last);
      }
      current = null;
    };
    const join = (spot: Spot, mark: Mark) => {
      const at: [number, number] = [toUnits(spot.u), toUnits(spot.v)];
      const piece = pieceFor(spot);
      piece.changed = true;
      if (!current) {
        let lines = piece.lines.get(spot.surface);
        if (!lines) piece.lines.set(spot.surface, lines = { strokes: [], widths: [] });
        current = { stroke: [], widths: [], last: at, mark };
        lines.strokes.push(current.stroke);
        lines.widths.push(current.widths);
        add(...at);
        return;
      }
      const { stroke } = current;
      current.last = at;
      current.mark = mark;
      if (Math.hypot(at[0] - stroke.at(-2)!, at[1] - stroke.at(-1)!) >= SPARE) add(...at);
    };
    /** Carries the line on toward where the nib is now, or all the way there at the end. */
    const follow = (nib: Nib, end = false) => {
      const { nib: old, mark: start } = before!;
      const goal = end ? nib : { x: (old.x + nib.x) / 2, y: (old.y + nib.y) / 2 };
      const width = end ? nib.width : (old.width + nib.width) / 2;
      const way = bend(before!.touch, old, goal);
      way.forEach(({ x, y }, i) => {
        const { touch: from, mark: past } = before!;
        const to: Touch = { x, y, spot: pick(x, y) };
        const length = Math.hypot(x - from.x, y - from.y);
        const mark = { travelled: past.travelled + length, width: start.width + (width - start.width) * ((i + 1) / way.length) };
        trace(from, to, pick, (spot, at) => {
          const share = length ? Math.hypot(at.x - from.x, at.y - from.y) / length : 1;
          join(spot, { travelled: past.travelled + length * share, width: past.width + (mark.width - past.width) * share });
        }, lift);
        before = { touch: to, mark, nib: old };
      });
      before!.nib = nib;
      return { spot: before!.touch.spot, length: before!.mark.travelled - start.travelled };
    };
    const redraw = () => {
      for (const piece of pieces.values()) {
        if (!piece.changed) continue;
        piece.changed = false;
        const ink = noInk();
        for (const [surface, lines] of piece.lines) addInk(ink, surface, lines, piece.isolated);
        piece.mesh.geometry.dispose();
        piece.mesh.geometry = new BufferGeometry();
        fillInk(piece.mesh.geometry, ink);
      }
    };

    /** Only a real pen's pressure means anything: a mouse always says a half. */
    const pressOf = (event: PointerEvent): Press => ({
      x: event.clientX, y: event.clientY, time: event.timeStamp, pressure: event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : undefined,
    });
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || pen !== null) return;
      pen = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
      const nib = pressNib(pressOf(event));
      const spot = pick(nib.x, nib.y);
      const mark = { travelled: 0, width: nib.width };
      before = { touch: { x: nib.x, y: nib.y, spot }, mark, nib };
      line = [];
      if (spot) join(spot, mark);
      redraw();
    };
    const move = (event: PointerEvent) => {
      if (!before || event.pointerId !== pen || !(event.buttons & 1)) return;
      const between = event.getCoalescedEvents?.() ?? [];
      for (const each of between.length ? between : [event]) {
        const { spot, length } = follow(moveNib(before.nib, pressOf(each)));
        if (spot) scratch(length * (between.length || 1), isWall(spot.surface));
      }
      redraw();
    };
    const up = (event?: PointerEvent) => {
      if (event && event.pointerId !== pen) return;
      if (before) follow(liftNib(before.nib), true);
      lift();
      if (before) finish(line, before.mark.travelled);
      line = [];
      before = null;
      pen = null;
      // The end has tapered.
      for (const piece of pieces.values()) piece.changed = true;
      redraw();
    };

    let saved = false;
    const save = () => {
      if (saved) return;
      saved = true;
      up();
      for (const { mesh, name, lines } of pieces.values()) {
        const remove = () => {
          fresh.remove(mesh);
          mesh.geometry.dispose();
        };
        void name.then((room) => {
          for (const [surface, { strokes, widths }] of lines) {
            const less = strokes.map((stroke, i) => simplify(stroke, widths[i]!));
            addMine(room, surface, { strokes: less.map(({ stroke }) => stroke), widths: less.map((each) => each.widths!) });
          }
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

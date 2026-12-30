import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { Group, Mesh, Vector3, type BufferGeometry } from 'three';
import type { Surface } from '../../server/shared.ts';
import { facingOf, kindAfter, typeOf } from '../engine/rooms.ts';
import { offset } from '../world/neighbourhood.ts';
import { bend, finish, liftNib, moveNib, pressNib, taper, type Nib, type Placed, type Press } from '../world/nib.ts';
import { simplify, toUnits, type Lines } from '../world/strokes.ts';
import { isWall, spotAt, type Spot } from '../world/surfaces.ts';
import { trace, type Touch } from '../world/trace.ts';
import { LiveInk, type LiveStroke } from './liveInk.ts';
import { addMine, roomNames, sendAll } from './marks.ts';
import { captureMouse, releaseMouse } from './mouse.ts';
import { inkMaterial } from './paint.ts';
import { rayAt } from './ray.ts';
import { scratch } from './sound.ts';
import { currentRoom, useInterface, world } from './state.ts';

/** Shortest distance between points while drawing, in units of 2 mm. */
const SPARE = 3;
/** Finished lines are saved this often while the player goes on drawing, so little is lost if the page closes or crashes. */
const SAVE_SECONDS = 30;

type Mark = Pick<Placed, 'travelled' | 'width'>;

/** What has been drawn in one room since it was last saved. A line can cross into the next. */
interface Piece {
  mesh: Mesh<BufferGeometry>;
  ink: LiveInk;
  name: Promise<string>;
  lines: Map<Surface, Required<Lines>>;
}

/**
 * Press E facing a surface to stand still and draw with the mouse. Lines carry on round corners and
 * over edges onto whatever else can be drawn on. Pressing E again, Esc or
 * the check mark finishes. Lines are saved for good as the player goes along, without a word.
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
    let current: LiveStroke & { piece: Piece; last: [number, number]; mark: Mark } | null = null;
    /** Where the line has got to, which follows a little behind the hand. */
    let before: { touch: Touch; mark: Mark; nib: Nib } | null = null;
    /** Every point since the mouse went down, across all surfaces, so the end can taper once it is known. */
    let line: Placed[] = [];
    /** The finger or mouse that is drawing. Any others are ignored. */
    let pen: number | null = null;
    /** Time to save, as soon as no line is half finished. */
    let due = false;

    const nameOf = ({ floor, q, r }: Spot['room']) => roomNames(origin, [{ floor: steps.floor + floor, q: steps.q + q, r: steps.r + r }]).then(([name]) => name!);
    const pieceFor = ({ room }: Spot): Piece => {
      const id = `${room.floor},${room.q},${room.r}`;
      const known = pieces.get(id);
      if (known) return known;
      const there = kindAfter(kind, room.floor, room.q, room.r);
      const ink = new LiveInk(typeOf(there) === 'isolated');
      const mesh = new Mesh(ink.geometry, inkMaterial);
      mesh.frustumCulled = false;
      const centre = offset(room.floor, room.q, room.r);
      mesh.position.set(centre.x, centre.y, centre.z);
      mesh.rotation.y = facingOf(there) === '+' ? 0 : Math.PI;
      const name = nameOf(room);
      name.catch(() => {}); // reported when saving
      const piece = { mesh, ink, name, lines: new Map() };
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
        redraw();
      }
      current = null;
    };
    const join = (spot: Spot, mark: Mark) => {
      const at: [number, number] = [toUnits(spot.u), toUnits(spot.v)];
      const piece = pieceFor(spot);
      if (!current) {
        let lines = piece.lines.get(spot.surface);
        if (!lines) piece.lines.set(spot.surface, lines = { strokes: [], widths: [] });
        current = { surface: spot.surface, stroke: [], widths: [], piece, last: at, mark };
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
    /** Adds the newest stretch of the line to the picture. */
    const redraw = () => {
      if (!current) return;
      const { ink, mesh } = current.piece;
      ink.extend(current);
      mesh.geometry = ink.geometry;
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
      for (const { ink, mesh } of pieces.values()) {
        ink.settle();
        mesh.geometry = ink.geometry;
      }
      if (due) void save();
    };

    /** Hands finished lines over to be saved. They stay in view, and the player can go on drawing. */
    const save = () => {
      due = false;
      const finished = [...pieces.values()];
      pieces.clear();
      return Promise.all(finished.map(({ mesh, name, lines }) => {
        const remove = () => {
          fresh.remove(mesh);
          mesh.geometry.dispose();
        };
        return name.then((room) => {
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
      }));
    };
    const timer = setInterval(() => {
      due = true;
      if (pen === null) void save(); // or else when the line is finished
    }, SAVE_SECONDS * 1000);
    /** Phones often close a hidden page without telling it. */
    const leave = (event: Event) => {
      if (event.type !== 'pagehide' && !document.hidden) return;
      up();
      void save().then(sendAll);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    document.addEventListener('visibilitychange', leave);
    window.addEventListener('pagehide', leave);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('pagehide', leave);
      clearInterval(timer);
      up();
      void save();
    };
  }, [camera, canvas, fresh, screen]);

  return <primitive object={fresh} />;
}

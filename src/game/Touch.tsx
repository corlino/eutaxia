import { useEffect, useRef, useState } from 'react';
import { spotAt } from '../world/surfaces.ts';
import { rayThrough } from './ray.ts';
import { useInterface, world } from './state.ts';

/** How far the middle of the joystick moves, in pixels. */
const THROW = 44;
/** Smaller movements than this share of the way are a resting thumb. */
const REST = 0.12;

/** See-through controls along the bottom, for players using a finger. Dragging anywhere else looks around. */
export function Touch() {
  const show = useInterface((state) => state.show);
  const [hint, setHint] = useState('');
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(''), 3500);
    return () => clearTimeout(timer);
  }, [hint]);

  const draw = () => {
    const { camera, walker } = world;
    // Anything in reach that is on the screen will do, since a finger can start anywhere.
    const places = [-0.9, -0.45, 0, 0.45, 0.9];
    const near = camera && places.some((x) => places.some((y) => spotAt(walker, camera.position, rayThrough(camera, x, y))));
    if (near) show({ at: 'scribe' });
    else setHint('Move closer to a wall, floor or desk to draw.');
  };

  return (
    <div className="hud" data-testid="hud">
      <Stick />
      <p role="status">{hint}</p>
      <div className="keys">
        <button type="button" aria-label="Draw" onClick={draw}>
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M4 22l1.5-6L17 4.500l4.500 4.500L10 20.500zM14 7.500l4.500 4.500" /></svg>
        </button>
        <button type="button" aria-label="Menu" onClick={() => show({ at: 'door' })}>
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M5 8h16M5 13h16M5 18h16" /></svg>
        </button>
      </div>
    </div>
  );
}

/** Drag the middle to walk. The further it goes, the faster the walk. */
function Stick() {
  const knob = useRef<HTMLDivElement>(null);
  const finger = useRef<{ id: number; x: number; y: number } | null>(null);
  const rest = () => {
    finger.current = null;
    world.stick = { forward: 0, right: 0 };
    if (knob.current) knob.current.style.transform = '';
  };
  useEffect(() => {
    // Switching apps can swallow the end of a touch.
    window.addEventListener('blur', rest);
    document.addEventListener('visibilitychange', rest);
    return () => {
      window.removeEventListener('blur', rest);
      document.removeEventListener('visibilitychange', rest);
      rest();
    };
  }, []);
  const follow = (event: React.PointerEvent) => {
    const from = finger.current;
    if (!from || from.id !== event.pointerId) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    const far = Math.hypot(dx, dy);
    const share = Math.min(1, far / THROW);
    const [x, y] = far ? [(dx / far) * share, (dy / far) * share] : [0, 0];
    world.stick = share < REST ? { forward: 0, right: 0 } : { forward: -y, right: x };
    knob.current!.style.transform = `translate(${x * THROW}px, ${y * THROW}px)`;
  };
  const end = (event: React.PointerEvent) => finger.current?.id === event.pointerId && rest();
  return (
    <div
      className="stick"
      data-testid="stick"
      role="img"
      aria-label="Walk"
      onPointerDown={(event) => {
        if (finger.current) return;
        const box = event.currentTarget.getBoundingClientRect();
        // Measured from the middle, so pressing one side sets off at once.
        finger.current = { id: event.pointerId, x: box.left + box.width / 2, y: box.top + box.height / 2 };
        follow(event);
      }}
      onPointerMove={follow}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <div ref={knob} />
    </div>
  );
}

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AgXToneMapping } from 'three';
import { applySteps, originRoom, plainAddress } from '../engine/location.ts';
import { typeOf } from '../engine/rooms.ts';
import { reach, VIEW } from '../world/neighbourhood.ts';
import { Books } from './Books.tsx';
import { Computer } from './Computer.tsx';
import { Drawings, marksInView } from './Drawings.tsx';
import { Library } from './Library.tsx';
import { Notice } from './Notice.tsx';
import { aimAt } from '../world/aim.ts';
import { captureMouse, lockRefused, releaseMouse } from './mouse.ts';
import { Player } from './Player.tsx';
import { rayAt } from './ray.ts';
import { Reader } from './Reader.tsx';
import { Scribe } from './Scribe.tsx';
import { Touch } from './Touch.tsx';
import { Footsteps } from './Footsteps.tsx';
import { Pace } from './Pace.tsx';
import { soundState, wake } from './sound.ts';
import { currentRoom, debug, useInterface, world } from './state.ts';
import './fonts/fonts.css';
import './game.css';

export function Game() {
  const { screen, show, dark, calm, setCalm, sound, setSound, touch, setTouch } = useInterface();
  const [sharpness, setSharpness] = useState(1.5);
  useEffect(() => {
    // Phones start with less distant detail, which hardly shows on a small screen.
    if (useInterface.getState().touch) reach.detail = Math.min(reach.detail, 0.7);
  }, []);
  const [notice, setNotice] = useState(false);
  const readout = useRef<HTMLPreElement>(null);

  // Fetched early, so the first book never opens with blank or changing letters.
  useEffect(() => {
    for (const font of ['Gelasio', 'DejaVu Mono']) document.fonts.load(`16px '${font}'`).catch(console.error);
  }, []);

  const enter = useCallback(() => {
    wake();
    show({ at: 'library' });
    void captureMouse();
  }, [show]);

  useEffect(() => {
    const unlocked = () => {
      if (!document.pointerLockElement && useInterface.getState().screen.at === 'library') show({ at: 'door' });
    };
    const escape = (event: KeyboardEvent) => {
      if (event.code !== 'Escape') return;
      const { at } = useInterface.getState().screen;
      if (at === 'door') setNotice(false);
      if (at === 'library') show({ at: 'door' });
      if (at === 'book' || at === 'computer' || at === 'scribe') show({ at: 'library' });
    };
    document.addEventListener('pointerlockchange', unlocked);
    window.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerlockchange', unlocked);
      window.removeEventListener('keydown', escape);
    };
  }, [show]);

  const pressed = useRef({ x: 0, y: 0, touch: false });
  const use = (event: React.MouseEvent) => {
    if (screen.at !== 'library') return;
    let { aim } = world;
    if (pressed.current.touch) {
      // Taps the thing itself, wherever it is on the screen.
      if (world.trip || !world.camera || Math.hypot(event.clientX - pressed.current.x, event.clientY - pressed.current.y) > 12) return;
      aim = aimAt(world.walker, world.camera.position, rayAt(world.camera, event.currentTarget, event.clientX, event.clientY));
    } else if (!document.pointerLockElement) {
      // The first click takes the mouse back. After a drag, it was only looking around.
      if (Math.hypot(event.clientX - pressed.current.x, event.clientY - pressed.current.y) > 4) return;
      if (!lockRefused()) return void captureMouse();
    }
    if (!aim) return;
    show(aim.kind === 'book' ? { at: 'book', book: { ...currentRoom(), slot: aim.slot } } : { at: 'computer', room: currentRoom() });
    releaseMouse();
  };

  return (
    <div className={touch ? 'game touch' : 'game'} onPointerUpCapture={(event) => setTouch(event.pointerType === 'touch')}>
      <div className={screen.at === 'scribe' ? 'view drawing' : 'view'} onPointerDown={(event) => (pressed.current = { x: event.clientX, y: event.clientY, touch: event.pointerType === 'touch' })} onClick={use}>
        <Canvas camera={{ fov: 70, near: 0.05, far: VIEW + 20 }} dpr={Math.min(sharpness, window.devicePixelRatio)} gl={{ powerPreference: 'high-performance', toneMapping: AgXToneMapping }}>
          <color attach="background" args={['#000000']} />
          <Player />
          <Library />
          <Books />
          <Drawings />
          <Scribe />
          <Footsteps />
          <Pace setSharpness={setSharpness} />
          {debug && <Measure readout={readout} />}
        </Canvas>
      </div>
      {screen.at === 'library' && (touch ? <Touch /> : <div className="dot" />)}
      {debug && <pre ref={readout} className="readout" data-testid="readout" />}
      <div className="dark" style={{ opacity: dark ? 1 : 0 }} />
      {screen.at === 'book' && <Reader key={JSON.stringify(screen.book)} book={screen.book} close={enter} />}
      {screen.at === 'computer' && <Computer room={screen.room} close={enter} />}
      {screen.at === 'scribe' && (
        <div className="scribing">
          <button type="button" onClick={enter}>Done</button>
        </div>
      )}
      <Unsaved />
      {screen.at === 'door' && notice && <Notice close={() => setNotice(false)} />}
      {screen.at === 'door' && !notice && (
        <div className="over door">
          <button type="button" autoFocus onClick={enter}>Enter</button>
          {touch ? (
            <>
              <p>Drag the circle to walk. Drag anywhere else to look. Tap a book or computer to use it.</p>
              {!matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches && <p className="tip">To fill the screen, open your browser’s share or menu button and choose Add to Home Screen.</p>}
            </>
          ) : (
            <p>WASD or arrow keys to walk. Mouse to look. Click to use. E to draw. Space to jump. Esc to stop.</p>
          )}
          <label>
            <input type="checkbox" checked={calm} onChange={(event) => setCalm(event.target.checked)} /> Reduce motion
          </label>
          <label>
            <input type="checkbox" checked={sound} onChange={(event) => setSound(event.target.checked)} /> Sound
          </label>
          <button type="button" className="small" onClick={() => setNotice(true)}>Privacy and reporting</button>
        </div>
      )}
    </div>
  );
}

/** Appears only when drawings could not be saved. */
function Unsaved() {
  const problem = useInterface((state) => state.problem);
  return problem ? <p className="unsaved" role="alert">{problem}</p> : null;
}

function Measure({ readout }: { readout: React.RefObject<HTMLPreElement | null> }) {
  const gl = useThree((state) => state.gl);
  const tally = useRef({ frames: 0, since: performance.now(), slowest: 0, last: performance.now() });
  useFrame(() => {
    const t = tally.current;
    const now = performance.now();
    t.frames++;
    t.slowest = Math.max(t.slowest, now - t.last);
    t.last = now;
    if (now - t.since < 500 || !readout.current) return;
    const { calls, triangles } = gl.info.render;
    const { walker, base, aim, trip } = world;
    // Search results are too long to work out here, so only short addresses are shown.
    const address = base.origin.kind === 'place' ? plainAddress(applySteps(originRoom(base.origin), currentRoom().steps)) : `${base.origin.kind} result ${JSON.stringify(currentRoom().steps)}`;
    readout.current.textContent = [
      address,
      `${typeOf(walker.kind)}${walker.flight === null ? '' : ', on stairs'}${trip ? `, ${trip.stage}` : ''}`,
      `${Math.round((t.frames * 1000) / (now - t.since))} fps, slowest ${Math.round(t.slowest)} ms, ${calls} draw calls, ${triangles.toLocaleString('en')} triangles`,
      `${walker.x.toFixed(2)}, ${walker.y.toFixed(2)}, ${walker.z.toFixed(2)}`,
      aim ? (aim.kind === 'book' ? `aim: book ${aim.slot}` : 'aim: computer') : 'aim: nothing',
      `drawings: ${marksInView()}`,
      `sound: ${soundState()}`,
    ].join('\n');
    Object.assign(t, { frames: 0, since: now, slowest: 0 });
  });
  return null;
}

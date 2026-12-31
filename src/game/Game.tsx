import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AgXToneMapping } from 'three';
import { applySteps, originRoom, plainAddress } from '../engine/location.ts';
import { typeOf } from '../engine/rooms.ts';
import { reach, VIEW } from '../world/neighbourhood.ts';
import { Books } from './Books.tsx';
import { Computer } from './Computer.tsx';
import { Drawings, marksInView } from './Drawings.tsx';
import { Dust } from './Dust.tsx';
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
import { isLit } from './paint.ts';
import { soundState, wake } from './sound.ts';
import { titlesWritten } from './spines.ts';
import { currentRoom, debug, useInterface, world } from './state.ts';
import './fonts/fonts.css';
import './game.css';

export function Game() {
  const { screen, show, dark, sound, setSound, touch, setTouch } = useInterface();
  const [sharpness, setSharpness] = useState(1.5);
  useEffect(() => {
    // Phones start with less distant detail, which hardly shows on a small screen.
    if (useInterface.getState().touch) reach.detail = Math.min(reach.detail, 0.7);
  }, []);
  const [notice, setNotice] = useState(false);
  const [ready, setReady] = useState(false);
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
          <Dust />
          <Library />
          <Books />
          <Drawings />
          <Scribe />
          <Footsteps />
          <Pace setSharpness={setSharpness} />
          <Ready then={setReady} />
          {debug && <Measure readout={readout} />}
        </Canvas>
      </div>
      {screen.at === 'library' && (touch ? <Touch /> : <div className="dot" />)}
      {debug && <pre ref={readout} className="readout" data-testid="readout" />}
      {screen.at !== 'book' && screen.at !== 'computer' && <Speaker on={sound} change={setSound} />}
      <div className="dark" style={{ opacity: dark ? 1 : 0 }} />
      <div className={ready ? 'curtain lifted' : 'curtain'} />
      {screen.at === 'book' && <Reader key={JSON.stringify(screen.book)} book={screen.book} close={enter} />}
      {screen.at === 'computer' && <Computer room={screen.room} close={enter} />}
      {screen.at === 'scribe' && (
        <button type="button" className="finish" aria-label="Done" title="Done" onClick={enter}>
          <svg aria-hidden="true" width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 16l6 6L24 8" /></svg>
        </button>
      )}
      <Unsaved />
      {screen.at === 'door' && notice && <Notice close={() => setNotice(false)} />}
      {screen.at === 'door' && !notice && (
        <div className="over door">
          <button type="button" className="play" aria-label="Play" autoFocus onClick={enter}>
            <svg aria-hidden="true" width="44" height="44" viewBox="0 0 44 44" fill="currentColor"><path d="M14 8l22 14-22 14z" /></svg>
          </button>
          <button type="button" className="privacy" onClick={() => setNotice(true)}>Privacy and reporting</button>
        </div>
      )}
    </div>
  );
}

/** Lifts the black once the room is really on the screen. The first frames are slow, and would spoil the fade. */
function Ready({ then }: { then: (ready: boolean) => void }) {
  const frames = useRef(0);
  useFrame(({ clock }) => {
    if (!isLit() && clock.elapsedTime < 8) return; // never leave the player in the dark for good
    if (++frames.current === 5) then(true);
  });
  return null;
}

function Speaker({ on, change }: { on: boolean; change: (on: boolean) => void }) {
  const label = on ? 'Mute sound' : 'Turn on sound';
  return (
    // Never takes the keyboard from a click, or jumping would press it again.
    <button type="button" className="speaker" aria-label={label} title={label} onMouseDown={(event) => event.preventDefault()} onClick={() => change(!on)}>
      <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 10v6h4l6 5V5L8 10z" />
        <path d={on ? 'M17.500 9.500a5 5 0 0 1 0 7M20 6.500a9.200 9.200 0 0 1 0 13' : 'M18 10l5 6M23 10l-5 6'} />
      </svg>
    </button>
  );
}

/** Appears only when drawings could not be saved, and never while the player is drawing. */
function Unsaved() {
  const problem = useInterface((state) => state.problem);
  const drawing = useInterface((state) => state.screen.at === 'scribe');
  return problem && !drawing ? <p className="unsaved" role="alert">{problem}</p> : null;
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
      `titles: ${titlesWritten()}`,
    ].join('\n');
    Object.assign(t, { frames: 0, since: now, slowest: 0 });
  });
  return null;
}

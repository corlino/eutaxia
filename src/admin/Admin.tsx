import { useState, type FormEvent } from 'react';
import type { AdminItem } from '../../server/shared.ts';
import { originRoom, parseAddress } from '../engine/location.ts';
import { hex, roomKey } from '../engine/fingerprints.ts';
import { LINE } from '../world/strokes.ts';
import { isUpright } from '../world/surfaces.ts';
import { api } from '../game/api.ts';
import { loadCode, readCode } from '../game/codes.ts';
import { library } from '../worker/library.ts';
import './admin.css';

/** The private hide switch, opened with ?admin. The password is kept only until the page closes. */
export function Admin() {
  const [secret, setSecret] = useState('');
  const [kind, setKind] = useState<AdminItem['kind']>('post');
  const [room, setRoom] = useState<string>();
  const [items, setItems] = useState<AdminItem[]>();
  const [more, setMore] = useState(false);
  const [message, setMessage] = useState('');

  const attempt = async (work: () => Promise<void>) => {
    setMessage('');
    try {
      await work();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const load = (password: string, which: AdminItem['kind'], inRoom?: string, before?: number) => attempt(async () => {
    const page = await api.adminRecent(password, which, { ...(before !== undefined && { before }), ...(inRoom && { room: inRoom }) });
    setSecret(password);
    setKind(which);
    setRoom(inRoom);
    setItems((shown) => (before === undefined ? page.items : [...(shown ?? []), ...page.items]));
    setMore(page.more);
  });

  const login = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void load(String(new FormData(event.currentTarget).get('password')), 'post');
  };

  const findRoom = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get('room')).trim();
    void attempt(async () => {
      if (!text) return load(secret, 'drawing');
      const code = readCode(text);
      const location = parseAddress(text) ?? (code && (await loadCode(code)));
      if (!location) throw new Error('That is not an address or a code.');
      const name = location.origin.kind === 'place' ? hex(await roomKey(originRoom(location.origin))) : '';
      const [named] = name && !Object.values(location.steps).some(Boolean) ? [name] : await library.roomKeys(location, [{ floor: 0, q: 0, r: 0 }]);
      await load(secret, 'drawing', named);
    });
  };

  const hide = (item: AdminItem) => attempt(async () => {
    await api.adminHide(secret, item.kind, item.id, !item.hidden);
    setItems((shown) => shown?.map((each) => (each.id === item.id ? { ...each, hidden: !item.hidden } : each)));
  });

  return (
    <main className="admin">
      <h1>Hide content</h1>
      {!items ? (
        <form onSubmit={login}>
          <label>Password <input name="password" type="password" required autoFocus autoComplete="current-password" /></label>
          <button>Open</button>
        </form>
      ) : (
        <>
          <nav>
            <button type="button" aria-pressed={kind === 'post'} onClick={() => void load(secret, 'post')}>Posts</button>
            <button type="button" aria-pressed={kind === 'drawing'} onClick={() => void load(secret, 'drawing')}>Drawings</button>
            {kind === 'drawing' && (
              <form onSubmit={findRoom}>
                <label>Room or book <input name="room" placeholder="Address or code" /></label>
                <button>Show this room</button>
              </form>
            )}
          </nav>
          {!items.length && <p>{room ? 'Nobody has drawn in this room.' : 'Nothing here yet.'}</p>}
          <ul>
            {items.map((item) => (
              <li key={item.id} className={item.hidden ? 'gone' : ''} data-testid="item">
                {item.kind === 'post' ? <div><strong>{item.name}</strong><p>{item.message}</p></div> : <Sketch item={item} />}
                <span>{new Date(item.at).toLocaleString()}{item.kind === 'drawing' && `, ${item.surface}`}</span>
                <button type="button" onClick={() => void hide(item)}>{item.hidden ? 'Restore' : 'Hide'}</button>
              </li>
            ))}
          </ul>
          {more && <button type="button" onClick={() => void load(secret, kind, room, items.at(-1)!.id)}>Older</button>}
          <p>Hidden drawings can stay visible for a few minutes, and until the page is reloaded for anyone already looking at them.</p>
        </>
      )}
      <p role="alert">{message}</p>
    </main>
  );
}

/** Seen as a player facing it would, so writing is readable. */
function Sketch({ item }: { item: Extract<AdminItem, { kind: 'drawing' }> }) {
  // Pictures on a page count downward, so the second number is turned over to put walls the right way up.
  const across = isUpright(item.surface) ? 1 : -1;
  const flat = item.strokes.map((stroke) => stroke.map((n, i) => (i % 2 ? -n : n * across)));
  const us = flat.flatMap((s) => s.filter((_, i) => i % 2 === 0));
  const vs = flat.flatMap((s) => s.filter((_, i) => i % 2 === 1));
  const [left, top] = [Math.min(...us) - 20, Math.min(...vs) - 20];
  const box = [left, top, Math.max(...us) + 20 - left, Math.max(...vs) + 20 - top];
  return (
    <svg strokeWidth={LINE} viewBox={box.join(' ')} role="img" aria-label="Drawing">
      {flat.map((stroke, i) => {
        const widths = item.widths?.[i];
        if (!widths) return <polyline key={i} points={stroke.length === 2 ? [...stroke, ...stroke].join(' ') : stroke.join(' ')} />;
        const at = (k: number) => stroke.slice(k * 2, k * 2 + 2).join(' ');
        return widths.map((width, k) => (k > 0 || widths.length === 1) && <path key={`${i} ${k}`} strokeWidth={(width + widths[Math.max(0, k - 1)]!) / 20} d={`M${at(Math.max(0, k - 1))}L${at(k)}`} />);
      })}
    </svg>
  );
}

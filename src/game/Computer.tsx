import { useEffect, useState, type FormEvent } from 'react';
import { pageText, SearchError, type BookText } from '../engine/books.ts';
import { COLUMNS, LINES } from '../engine/constants.ts';
import { parseAddress, type Location } from '../engine/location.ts';
import { library } from '../worker/library.ts';
import { About } from './About.tsx';
import { ApiError } from './api.ts';
import { loadCode, readCode } from './codes.ts';
import { Copy } from './Copy.tsx';
import logo from './logo/name.svg?inline';
import { PageView, type Mark } from './PageView.tsx';
import { computerReady, pressKey, startComputer } from './sound.ts';
import { travelTo } from './travel.ts';
import { Forum, useForum } from './Forum.tsx';

const APPS = { search: 'Search', forum: 'Forum', about: 'About the library' } as const;
type App = keyof typeof APPS | null;

const START_SECONDS = 2;

export function Computer({ room, close }: { room: Location; close: () => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    startComputer();
    const timer = setTimeout(() => {
      setReady(true);
      computerReady();
    }, START_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, []);
  const [name, setName] = useState('');
  const [app, setApp] = useState<App>(null);
  const [here, setHere] = useState('');
  const forum = useForum(name !== '');
  useEffect(() => {
    let current = true;
    library.describe(room).then(({ address }) => current && setHere(address), console.error);
    return () => {
      current = false;
    };
  }, [room]);

  const login = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setName(String(new FormData(event.currentTarget).get('name')).trim());
  };

  return (
    <div className="over" role="dialog" aria-label="Computer" onKeyDown={(event) => !event.repeat && pressKey()} onPointerDown={pressKey}>
      <div className={ready && app === null ? 'computer home' : 'computer'}>
        {ready && (
          <header>
            <span className="where">
              <span data-testid="here">You are here: {here}</span>
              <Copy location={room} />
            </span>
            <button type="button" onClick={close}>Leave</button>
          </header>
        )}
        {!ready ? (
          <div className="boot">
            <img src={logo} alt="Eutaxia" />
            <div className="starting" role="progressbar" aria-label="Starting">
              <div style={{ animationDuration: `${START_SECONDS}s` }} />
            </div>
          </div>
        ) : app === null ? (
          <nav className="desktop">
            <Icon label="Search" open={() => setApp('search')}><circle cx="20" cy="20" r="11" /><path d="M28 28l11 11" /></Icon>
            <Icon label="Forum" open={() => setApp('forum')}><path d="M6 9h36v23H22l-9 8v-8H6z" /></Icon>
            <Icon label="About" open={() => setApp('about')}><circle cx="24" cy="24" r="18" /><path d="M24 22v12M24 14v3" /></Icon>
          </nav>
        ) : (
          <section>
            <div className="heading">
              <h2>{APPS[app]}</h2>
              {app === 'forum' && name && (
                <span className="who">
                  {name} <button type="button" onClick={() => setName('')}>Log out</button>
                </span>
              )}
              <button type="button" onClick={() => setApp(null)}>Close</button>
            </div>
            {app === 'about' ? <About /> : app === 'search' ? <Search /> : name ? <Forum name={name} forum={forum} /> : (
              <form className="login" onSubmit={login}>
                <label>
                  Name
                  <input name="name" autoFocus required pattern=".*\S.*" maxLength={30} autoComplete="off" />
                </label>
                <button>Log in</button>
                <p>Names and posts are public.</p>
              </form>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function Icon({ label, open, children }: { label: string; open: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={open}>
      <svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.5">{children}</svg>
      {label}
    </button>
  );
}

const KINDS = {
  text: { label: 'Text', hint: 'Letters, spaces, periods and commas', button: 'Search' },
  title: { label: 'Title', hint: 'Up to 10 letters and spaces', button: 'Search' },
  place: { label: 'Address or code', hint: 'F12 · R408,-93 or K7M2-Q9XD', button: 'Find' },
} as const;
type Kind = keyof typeof KINDS;

interface Result {
  location: Location;
  address: string;
  title?: string;
  book?: BookText;
  mark?: Mark | null;
}

async function find(kind: Kind, value: string): Promise<Result> {
  let location: Location;
  if (kind === 'text') location = (await library.searchText(value)).location;
  else if (kind === 'title') location = (await library.searchTitle(value)).location;
  else {
    const code = readCode(value);
    const found = parseAddress(value) ?? (code && (await loadCode(code)));
    if (!found && /…|\.\.\./.test(value)) throw new SearchError('That address is shortened, so it cannot be found. Ask for one made with the copy button.');
    if (!found) throw new SearchError(code ? 'No location has that code.' : 'That is not an address or a code.');
    location = found;
  }
  const { address } = await library.describe(location);
  if (kind === 'text') {
    const [book, mark] = await Promise.all([library.open(location), library.mark(location)]);
    return { location, address, book, mark };
  }
  if (location.slot === undefined) return { location, address };
  return { location, address, title: (await library.cover(location)).title };
}

function Search() {
  const [kind, setKind] = useState<Kind>('text');
  const [result, setResult] = useState<Result>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('query'));
    setBusy(true);
    setResult(undefined);
    setMessage('Searching…');
    try {
      setResult(await find(kind, value));
      setMessage('');
    } catch (error) {
      const known = error instanceof SearchError || error instanceof ApiError;
      if (!known) console.error(error);
      setMessage(known ? error.message : 'The search failed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const middle = result?.mark ? Math.floor(result.mark.offset / COLUMNS) : 0;
  const top = Math.max(0, Math.min(LINES - 7, middle - 3));

  return (
    <>
      <form className="search" onSubmit={(event) => void submit(event)}>
        <fieldset disabled={busy}>
          <legend className="hidden">Search for</legend>
          {(Object.keys(KINDS) as Kind[]).map((k) => (
            <label key={k}>
              <input type="radio" name="kind" checked={kind === k} onChange={() => { setKind(k); setResult(undefined); setMessage(''); }} /> {KINDS[k].label}
            </label>
          ))}
        </fieldset>
        <div className="query">
          <input key={kind} name="query" aria-label={KINDS[kind].label} placeholder={KINDS[kind].hint} autoFocus autoComplete="off" />
          <button disabled={busy}>{KINDS[kind].button}</button>
        </div>
      </form>
      <p role="status">{message}</p>
      {result && (
        <article data-testid="result">
          <h3>{result.address}</h3>
          {result.title !== undefined && <p>Title: {result.title || 'blank'}</p>}
          {result.book && <PageView text={pageText(result.book, result.location.page ?? 1)} mark={result.mark} from={top} to={top + 7} />}
          <p className="actions">
            <button type="button" onClick={() => void travelTo(result.location)}>Go to location</button>
            <Copy location={result.location} />
          </p>
        </article>
      )}
    </>
  );
}

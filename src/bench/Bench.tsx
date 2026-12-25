import './bench.css';
import { useRef, useState, type FormEvent } from 'react';
import { pageText, type BookText } from '../engine/books.ts';
import { COLUMNS, LINES, PAGES } from '../engine/constants.ts';
import { CLOTH_COLOURS } from '../engine/fingerprints.ts';
import { parseAddress, place, type Location } from '../engine/location.ts';
import { randomStart } from '../engine/rooms.ts';
import { library } from '../worker/library.ts';

/** Stage 1 test page. The 3D library replaces it; nothing in the game depends on it. */
interface Shown {
  address: string;
  type: string;
  title: string;
  cloth: keyof typeof CLOTH_COLOURS;
  book: BookText;
  fingerprint: string;
  milliseconds: number;
  highlight?: { page: number; start: number; length: number };
}

export function Bench() {
  const [shown, setShown] = useState<Shown>();
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  async function run(find: () => Promise<{ location: Location; offset?: number; length?: number }>) {
    const turn = ++latest.current;
    setBusy(true);
    setMessage('');
    try {
      const { location, offset, length } = await find();
      const [about, cover] = await Promise.all([library.describe(location), library.cover(location)]);
      const started = performance.now();
      const book = await library.open(location);
      const milliseconds = performance.now() - started;
      const fingerprint = await library.fingerprint(book);
      if (turn !== latest.current) return;
      const first = location.page ?? 1;
      setPage(first);
      setShown({
        ...cover, book, fingerprint, milliseconds, address: about.address, type: about.type,
        ...(offset !== undefined && length !== undefined && { highlight: { page: first, start: offset, length } }),
      });
    } catch (error) {
      if (turn === latest.current) setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      if (turn === latest.current) setBusy(false);
    }
  }

  const submit = (find: (value: string) => ReturnType<Parameters<typeof run>[0]>) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('value'));
    void run(() => find(value));
  };

  const openAddress = async (value: string) => {
    const location = parseAddress(value);
    if (!location) throw new Error('That is not an address. Try F12 · R408,-93 · W2 · S5 · V17');
    return { location: { slot: 0, ...location } };
  };
  const wander = async () => {
    const { floor, q, r } = randomStart();
    return { location: { ...place(floor, q, r), slot: Math.floor(Math.random() * 672) } };
  };

  return (
    <main>
      <h1>Library address bench</h1>
      <p>A test page for the address formula. It is not the game.</p>
      <div className="forms">
        <Field label="Address" button="Open" initial="F12 · R408,-93 · W2 · S5 · V17" onSubmit={submit(openAddress)} />
        <Field
          label="Text in a book" button="Find text" initial="hello, stranger."
          onSubmit={submit(async (value) => ({ ...(await library.searchText(value)), length: value.length }))}
        />
        <Field label="Title" button="Find title" initial="babel" onSubmit={submit((value) => library.searchTitle(value))} />
        <button type="button" onClick={() => void run(wander)}>Random book</button>
      </div>
      <p role="status">{busy ? 'Looking…' : message}</p>
      {shown && (
        <article aria-busy={busy}>
          <h2 data-testid="address">{shown.address}</h2>
          <p>
            <span className="cloth" style={{ background: CLOTH_COLOURS[shown.cloth] }} /> Title{' '}
            <strong data-testid="title">{shown.title || '(blank)'}</strong>, {shown.cloth} cover, {shown.type} room. Opened in{' '}
            <span data-testid="time">{Math.round(shown.milliseconds)}</span> ms.
          </p>
          <label>
            Page{' '}
            <input
              type="number" min={1} max={PAGES} value={page}
              onChange={(e) => setPage(Math.min(PAGES, Math.max(1, Math.trunc(Number(e.target.value)) || 1)))}
            />{' '}
            of {PAGES}
          </label>
          <Page text={pageText(shown.book, page)} mark={shown.highlight?.page === page ? shown.highlight : undefined} />
          <p className="small">Fingerprint <code data-testid="fingerprint">{shown.fingerprint}</code></p>
        </article>
      )}
    </main>
  );
}

function Field(props: { label: string; button: string; initial: string; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return (
    <form onSubmit={props.onSubmit}>
      <label>
        {props.label}
        <input name="value" defaultValue={props.initial} />
      </label>
      <button>{props.button}</button>
    </form>
  );
}

function Page({ text, mark }: { text: string; mark?: { start: number; length: number } | undefined }) {
  const lines = Array.from({ length: LINES }, (_, n) => {
    const line = text.slice(n * COLUMNS, (n + 1) * COLUMNS);
    const from = mark ? Math.min(COLUMNS, Math.max(0, mark.start - n * COLUMNS)) : 0;
    const to = mark ? Math.min(COLUMNS, Math.max(0, mark.start + mark.length - n * COLUMNS)) : 0;
    return (
      <span key={n}>
        {line.slice(0, from)}
        {to > from && <mark>{line.slice(from, to)}</mark>}
        {line.slice(Math.max(from, to))}
        {'\n'}
      </span>
    );
  });
  return <pre data-testid="page" tabIndex={0}>{lines}</pre>;
}

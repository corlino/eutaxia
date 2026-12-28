import { useEffect, useMemo, useRef, useState } from 'react';
import { pageText, type BookText } from '../engine/books.ts';
import { PAGES } from '../engine/constants.ts';
import { dictionary, wordsIn } from '../engine/english.ts';
import { CLOTH_COLOURS } from '../engine/fingerprints.ts';
import { BLOT } from '../engine/inkblot.ts';
import type { Location } from '../engine/location.ts';
import { BINDING } from '../worker/binding.ts';
import { library } from '../worker/library.ts';
import { Copy } from './Copy.tsx';
import { PageView, type Mark } from './PageView.tsx';
import { highlight, useInterface } from './state.ts';
import { closeBook, openBook, turnPage } from './sound.ts';

let loading: Promise<ReturnType<typeof dictionary>> | undefined;
/** The dictionary is large, so it is only fetched once someone wants it. */
function useDictionary(wanted: boolean) {
  const [isWord, setIsWord] = useState<ReturnType<typeof dictionary>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!wanted) return setFailed(false);
    let current = true;
    loading ??= import('../engine/words/long.txt?raw').then((words) => dictionary(words.default));
    loading.then((ready) => current && setIsWord(() => ready), (error) => {
      console.error(error);
      loading = undefined;
      if (current) setFailed(true);
    });
    return () => {
      current = false;
    };
  }, [wanted]);
  return { isWord, failed };
}

type Cover = Awaited<ReturnType<typeof library.cover>>;

/** Page 0 is the cover. Arrows on screen, the arrow keys, or a click on the book turn the pages. */
export function Reader({ book, close }: { book: Location; close: () => void }) {
  const [cover, setCover] = useState<Cover>();
  const [binding, setBinding] = useState<Uint8Array<ArrayBuffer>>();
  const [text, setText] = useState<BookText>();
  const [mark, setMark] = useState<Mark | null>(null);
  const [page, setPage] = useState(0);
  /** What is in the page box while it is being typed, which may be nothing yet. */
  const [typed, setTyped] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  const touch = useInterface((state) => state.touch);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const fail = (error: unknown) => {
      console.error(error);
      if (current) setFailed(true);
    };
    library.cover(book).then((value) => current && setCover(value), fail);
    // Without its texture a cover is still a cover, so this may fail.
    library.binding(book).then((value) => current && setBinding(value), console.error);
    // Fetched while the cover is showing, so page 1 is ready on the next click.
    library.open(book).then((value) => current && setText(value), fail);
    if (highlight.shows(book)) library.mark(book).then((value) => current && setMark(value), fail);
    return () => {
      current = false;
    };
  }, [book]);

  const anglishize = useInterface((state) => state.anglishize);
  const setAnglishize = useInterface((state) => state.setAnglishize);
  const { isWord, failed: wordless } = useDictionary(anglishize);
  const letters = text && page > 0 ? pageText(text, page) : '';
  const words = useMemo(() => (anglishize && isWord ? wordsIn(letters, isWord) : []), [anglishize, isWord, letters]);

  useEffect(() => {
    openBook();
    return closeBook;
  }, []);
  const seen = useRef(0);
  useEffect(() => {
    if (seen.current !== page) turnPage();
    seen.current = page;
  }, [page]);

  const go = (to: number) => {
    setTyped(null);
    setPage(Math.min(PAGES, Math.max(0, Math.trunc(to) || 0)));
  };

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const by = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0;
      if (!by || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault(); // or it would also move the cursor in the page box
      setTyped(null);
      setPage((n) => Math.min(PAGES, Math.max(0, n + by)));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  return (
    <div className={big && page > 0 ? 'over reader big' : 'over reader'} role="dialog" aria-label="Book">
      {failed ? (
        <p>This book would not open. Close it and try again.</p>
      ) : page === 0 ? (
        <button type="button" className="cover" aria-label="Open the book" data-testid="cover" disabled={!cover} style={{ background: cover ? CLOTH_COLOURS[cover.cloth] : '#3a322a' }} onClick={() => go(1)}>
          {binding && <Binding paint={binding} />}
          <span className="title" data-testid="title">{cover?.title}</span>
          {cover && <Blot ink={cover.inkblot} />}
        </button>
      ) : (
        <button type="button" className="sheet" aria-label="Turn the page" disabled={!text} onClick={() => go(page + 1)}>
          {text && <PageView text={letters} mark={mark?.page === page ? mark : null} words={words} />}
        </button>
      )}
      <div className="bar">
        <div className="turn">
          <Turn label="Previous page" path="M15 4 7 12l8 8" disabled={page === 0} onClick={() => go(page - 1)} />
          <label>
            Page{' '}
            <input
              type="number" min={0} max={PAGES} value={typed ?? page}
              onFocus={(event) => event.target.select()}
              onChange={({ target: { value } }) => {
                if (value) go(Number(value));
                setTyped(Number(value) > PAGES ? null : value);
              }}
              onBlur={() => setTyped(null)}
            />{' '}
            of {PAGES}
          </label>
          <Turn label="Next page" path="m9 4 8 8-8 8" disabled={page === PAGES} onClick={() => go(page + 1)} />
        </div>
        {mark && mark.page !== page && <button type="button" onClick={() => go(mark.page)}>Go to page {mark.page}</button>}
        {page > 0 && (
          <button type="button" role="switch" aria-checked={anglishize} className="switch" title="Pick out English words" onClick={() => setAnglishize(!anglishize)}>
            <i aria-hidden="true" />
            Anglishize
          </button>
        )}
        {wordless && <span role="status">The words could not be loaded. Try again.</span>}
        {touch && page > 0 && <button type="button" aria-pressed={big} onClick={() => setBig(!big)}>{big ? 'Whole page' : 'Zoom in'}</button>}
        <Copy location={book} />
        <button type="button" autoFocus onClick={close}>Put back</button>
      </div>
    </div>
  );
}

function Turn({ label, path, ...button }: { label: string; path: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} {...button}>
      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d={path} />
      </svg>
    </button>
  );
}

function Binding({ paint }: { paint: Uint8Array<ArrayBuffer> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(paint.buffer), BINDING.width, BINDING.height), 0, 0);
  }, [paint]);
  return <canvas ref={canvas} className="binding" data-testid="binding" width={BINDING.width} height={BINDING.height} aria-hidden="true" />;
}

function Blot({ ink }: { ink: Uint8Array }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const image = context.createImageData(BLOT.width, BLOT.height);
    ink.forEach((strength, i) => (image.data[i * 4 + 3] = strength)); // black, with ink as opacity
    context.putImageData(image, 0, 0);
  }, [ink]);
  return <canvas ref={canvas} className="blot" width={BLOT.width} height={BLOT.height} aria-hidden="true" />;
}

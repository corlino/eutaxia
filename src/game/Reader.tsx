import { useEffect, useRef, useState } from 'react';
import { pageText, type BookText } from '../engine/books.ts';
import { PAGES } from '../engine/constants.ts';
import { CLOTH_COLOURS } from '../engine/fingerprints.ts';
import { BLOT } from '../engine/inkblot.ts';
import type { Location } from '../engine/location.ts';
import { library } from '../worker/library.ts';
import { Copy } from './Copy.tsx';
import { PageView, type Mark } from './PageView.tsx';
import { useInterface } from './state.ts';
import { closeBook, openBook, turnPage } from './sound.ts';

type Cover = Awaited<ReturnType<typeof library.cover>>;

/** The cover first, then page 1, then onward with each click. Page 0 is the cover. */
export function Reader({ book, close }: { book: Location; close: () => void }) {
  const [cover, setCover] = useState<Cover>();
  const [text, setText] = useState<BookText>();
  const [mark, setMark] = useState<Mark | null>(null);
  const [page, setPage] = useState(0);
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
    // Fetched while the cover is showing, so page 1 is ready on the next click.
    library.open(book).then((value) => current && setText(value), fail);
    library.mark(book).then((value) => current && setMark(value), fail);
    return () => {
      current = false;
    };
  }, [book]);

  useEffect(() => {
    openBook();
    return closeBook;
  }, []);
  const seen = useRef(0);
  useEffect(() => {
    if (seen.current !== page) turnPage();
    seen.current = page;
  }, [page]);

  const go = (to: number) => setPage(Math.min(PAGES, Math.max(0, Math.trunc(to) || 0)));

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.code === 'ArrowRight') setPage((n) => Math.min(PAGES, n + 1));
      if (event.code === 'ArrowLeft') setPage((n) => Math.max(0, n - 1));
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
          <span className="title" data-testid="title">{cover?.title}</span>
          {cover && <Blot ink={cover.inkblot} />}
        </button>
      ) : (
        <button type="button" className="sheet" aria-label="Turn the page" disabled={!text} onClick={() => go(page + 1)}>
          {text && <PageView text={pageText(text, page)} mark={mark?.page === page ? mark : null} />}
        </button>
      )}
      <div className="bar">
        <button type="button" disabled={page === 0} onClick={() => go(page - 1)}>Back</button>
        <label>
          Page <input type="number" min={1} max={PAGES} value={page || ''} onChange={(event) => go(Number(event.target.value))} /> of {PAGES}
        </label>
        {mark && mark.page !== page && <button type="button" onClick={() => go(mark.page)}>Go to page {mark.page}</button>}
        {touch && page > 0 && <button type="button" aria-pressed={big} onClick={() => setBig(!big)}>{big ? 'Whole page' : 'Zoom in'}</button>}
        <Copy location={book} />
        <button type="button" autoFocus onClick={close}>Put back</button>
      </div>
    </div>
  );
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
  return <canvas ref={canvas} width={BLOT.width} height={BLOT.height} aria-hidden="true" />;
}

import { COLUMNS } from '../engine/constants.ts';
import type { Found } from '../engine/english.ts';

export interface Mark {
  page: number;
  offset: number;
  length: number;
}

const NONE: Found[] = [];

/** Lines of a page, with a searched phrase highlighted even where it wraps, and any English words picked out around it. */
export function PageView({ text, mark, words = NONE, from = 0, to = text.length / COLUMNS }: { text: string; mark?: Mark | null | undefined; words?: Found[]; from?: number; to?: number }) {
  const lines = [];
  let next = 0;
  for (let n = from; n < to; n++) {
    const [first, last] = [n * COLUMNS, (n + 1) * COLUMNS];
    const inLine = (at: number) => Math.min(last, Math.max(first, at));
    const start = mark ? inLine(mark.offset) : last;
    const end = mark ? inLine(mark.offset + mark.length) : last;
    const parts = [];
    let at = first;
    const plain = (until: number) => {
      if (until > at) parts.push(text.slice(at, until));
      at = Math.max(at, until);
    };
    const phrase = () => {
      if (end <= start || at > start) return;
      plain(start);
      parts.push(<mark key="mark">{text.slice(start, end)}</mark>);
      at = end;
    };
    while (next < words.length && words[next]!.offset < first) next++;
    for (; next < words.length && words[next]!.offset < last; next++) {
      const { offset, length } = words[next]!;
      if (offset >= start) phrase();
      // The phrase is already picked out.
      if (offset < at || (end > start && offset < end && offset + length > start)) continue;
      plain(offset);
      parts.push(<span key={offset} className={length > 4 ? 'word long' : length === 4 ? 'word' : 'word short'}>{text.slice(offset, offset + length)}</span>);
      at = offset + length;
    }
    phrase();
    plain(last);
    lines.push(
      <span key={n}>
        {parts}
        {'\n'}
      </span>,
    );
  }
  return <pre className="page-text" data-testid="page">{lines}</pre>;
}

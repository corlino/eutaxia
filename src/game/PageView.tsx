import { COLUMNS } from '../engine/constants.ts';

export interface Mark {
  page: number;
  offset: number;
  length: number;
}

/** Lines of a page, with a searched phrase highlighted even where it wraps. */
export function PageView({ text, mark, from = 0, to = text.length / COLUMNS }: { text: string; mark?: Mark | null | undefined; from?: number; to?: number }) {
  const lines = [];
  for (let n = from; n < to; n++) {
    const line = text.slice(n * COLUMNS, (n + 1) * COLUMNS);
    const inLine = (at: number) => Math.min(COLUMNS, Math.max(0, at - n * COLUMNS));
    const start = mark ? inLine(mark.offset) : 0;
    const end = mark ? inLine(mark.offset + mark.length) : 0;
    lines.push(
      <span key={n}>
        {line.slice(0, start)}
        {end > start && <mark>{line.slice(start, end)}</mark>}
        {line.slice(end)}
        {'\n'}
      </span>,
    );
  }
  return <pre className="page-text" data-testid="page">{lines}</pre>;
}

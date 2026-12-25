/** Shape of the library. Changing any of these moves every book. See "World freeze" in PLAN.md. */
export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ .,';
export const BASE = 29;

export const WALLS = 3;
export const SHELVES = 7;
export const VOLUMES = 32;
export const BOOKS_PER_ROOM = WALLS * SHELVES * VOLUMES; // 672

export const PAGES = 410;
export const LINES = 40;
export const COLUMNS = 80;
export const PAGE_LENGTH = LINES * COLUMNS; // 3,200
export const BOOK_LENGTH = PAGES * PAGE_LENGTH; // 1,312,000

export const TITLE_LENGTH = 10;

/** Players wake within this distance of F0 R0,0. Safe to tune: it moves no books. */
export const START_RANGE = { floor: 20, room: 200 };

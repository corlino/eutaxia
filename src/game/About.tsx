import { BOOKS_PER_ROOM, COLUMNS, LINES, PAGES, SHELVES, VOLUMES, WALLS } from '../engine/constants.ts';
import { useInterface } from './state.ts';

/** What the library is and how to use it, opened from the computer. Must match what the game really does. */
export function About() {
  const touch = useInterface((state) => state.touch);
  return (
    <div className="about" data-testid="about">
      <p>
        This library has no end. Every room has {BOOKS_PER_ROOM} books: {WALLS} walls of {SHELVES} shelves, with {VOLUMES} books on each shelf. Every book
        has {PAGES} pages, and every page has {LINES} lines of {COLUMNS} characters. The books hold everything that can be written with A to Z, spaces,
        periods and commas. Almost all of it is noise.
      </p>

      <h3>Finding things</h3>
      <p>Search finds a book holding any words you type, or one with a title, or an address or code someone gave you. The copy button beside a location copies it to share.</p>

      <h3>Drawing</h3>
      <p>Draw on walls, floors, ceilings, bridges and desks. Drawings are public and permanent.</p>

      <h3>Controls</h3>
      {touch ? (
        <ul>
          <li>Circle: walk</li>
          <li>Drag: look around</li>
          <li>Tap: open a book or computer</li>
          <li>Pencil: draw</li>
          <li>Three lines: pause</li>
          {!matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches && <li>For full screen, choose Add to Home Screen in your browser’s menu</li>}
        </ul>
      ) : (
        <ul>
          <li>WASD or arrow keys: walk</li>
          <li>Mouse: look around</li>
          <li>Click: open a book or computer</li>
          <li>Left and right arrows: turn pages</li>
          <li>E: draw</li>
          <li>Space: jump</li>
          <li>Esc: pause</li>
        </ul>
      )}
    </div>
  );
}

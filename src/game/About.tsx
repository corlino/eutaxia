import { PAGES, SHELVES, VOLUMES, WALLS } from '../engine/constants.ts';
import { useInterface } from './state.ts';

/** What the library is and how to use it, opened from the computer. Must match what the game really does. */
export function About() {
  const touch = useInterface((state) => state.touch);
  return (
    <div className="about" data-testid="about">
      <p>This library has no end. Its books hold every page that can be written with the letters A to Z, spaces, periods and commas. Almost all of it is noise. Somewhere in it is everything anyone has said, or will.</p>

      <h3>Finding your way</h3>
      <p>Every room looks the same. Bridges lead to other rooms on the same floor, and stairs lead up and down. A room with no bridges has a computer like this one.</p>
      <p>An address such as F12 · R408,-93 · W2 · S5 · V17 · P212 gives the floor, room, wall, shelf, volume and page. Each room has {WALLS} walls of books, with {SHELVES} shelves of {VOLUMES} books. Each book has {PAGES} pages.</p>

      <h3>Searching</h3>
      <p>Open Search and type any words. They are already in a book here, and Search shows you where. You can also look for a book by its title, or enter an address or code that someone gave you. Go to location takes you there.</p>

      <h3>Sharing a place</h3>
      <p>Use the copy button beside an address, a book or your location at the top of this screen. Short addresses are copied whole. Long ones are shown with … in the middle, so they are copied as a short code instead. Paste either one into the forum, or into Search under Address or code.</p>

      <h3>Drawing</h3>
      <p>You can draw on walls, floors, ceilings, bridges and desks. You cannot draw on bookcases, stairs, railings, columns, lamps or computers. Drawings are public and permanent, and other people may find them.</p>

      <h3>Controls</h3>
      {touch ? (
        <ul>
          <li>Drag the circle to walk. Drag further to walk faster.</li>
          <li>Drag anywhere else to look around.</li>
          <li>Tap a book or computer nearby to open it.</li>
          <li>In a book, tap the arrows or the page to turn pages, or type a page number. Page 0 is the cover.</li>
          <li>Tap the pencil, then draw with one finger. Tap Done to finish.</li>
          <li>Sound starts off. Tap the speaker in the top left to turn it on.</li>
          <li>Tap the three lines to pause, reduce motion or read about privacy.</li>
          {!matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches && <li>To fill the screen, open your browser’s share or menu button and choose Add to Home Screen.</li>}
        </ul>
      ) : (
        <ul>
          <li>WASD or arrow keys to walk, and the mouse to look around.</li>
          <li>Click a book or computer nearby to open it.</li>
          <li>In a book, use the left and right arrow keys to turn pages, or type a page number. Page 0 is the cover.</li>
          <li>E to draw with the mouse, and E again to finish.</li>
          <li>Space to jump.</li>
          <li>Esc to pause and free the mouse. From there you can reduce motion or read about privacy.</li>
          <li>Sound starts off. Click the speaker in the top left to turn it on, after Esc if the mouse is hidden.</li>
        </ul>
      )}
    </div>
  );
}

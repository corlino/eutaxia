/**
 * Rewrites the two files of known answers that lock the world, golden.json and frozen.json.
 *
 * Never run this once anyone has drawn or shared a location in the public library. It accepts a
 * changed world, and every saved mark and code would then point to the wrong place.
 */
import { writeFileSync } from 'node:fs';
import { bookTitle, findText, findTitle, openBook, pageText } from './books.ts';
import { hex, inkblotSeed, roomCloths, roomKey, sha256 } from './fingerprints.ts';
import { originRoom, parseAddress } from './location.ts';
import { worldShape } from '../world/freeze.ts';

if (!process.argv.includes('--break-every-saved-mark')) {
  console.error('The world is locked. Read the top of src/engine/make-golden.ts before changing it.');
  process.exit(1);
}

const books = [];
for (const address of ['F0 R0,0 W1 S1 V1', 'F12 R408,-93 W2 S5 V17', 'F-7 R-200,199 W3 S7 V32', `F${'8'.repeat(300)} R-${'3'.repeat(300)},5 W1 S4 V9`]) {
  const location = parseAddress(address)!;
  const room = originRoom(location.origin);
  const slot = location.slot!;
  const key = await roomKey(room);
  const book = openBook(room, slot);
  books.push({
    address, title: bookTitle(room, slot), opening: pageText(book, 1).slice(0, 40), text: hex(await sha256(book)),
    room: hex(key), inkblot: hex(await inkblotSeed(key, slot)), cloths: hex(await sha256(roomCloths(key))),
  });
}
const text = findText('THE LIBRARY IS ENDLESS.', [1, 2, 3, 4]);
const title = findTitle('BABEL', [1, 2, 3, 4]);
const search = {
  phrase: 'THE LIBRARY IS ENDLESS.', page: text.page, offset: text.offset, slot: text.slot, room: hex(await roomKey(text.room)),
  title: 'BABEL', titleSlot: title.slot, titleRoom: hex(await roomKey(title.room)),
};
writeFileSync(new URL('./golden.json', import.meta.url), `${JSON.stringify({ books, search }, null, 2)}\n`);
writeFileSync(new URL('../world/frozen.json', import.meta.url), `${JSON.stringify(await worldShape(), null, 2)}\n`);

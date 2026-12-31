# Library simulation: game design and build plan

Sources: [game rules](https://claude.ai/artifact/MpuD7KDyyb68yuWhDh9MsM), [art direction](https://claude.ai/artifact/LZ5T87ZNcD2oKY3Lib4m7Q), and the recommended tech stack. The rules doc stays the authority on rules. This plan covers how to build them, what I tested, and what has been decided.

## 1. The game in one page

**Promise:** you are alone in an endless library that contains every possible book, and other people have been here.

**The player's loop**

1. Wake in a random room with no explanation: the view fades in from black and the game has already begun.
2. Wander: bridges across a floor, stairs between floors, books that are almost always noise.
3. Find a computer. It is never more than two moves away, but nothing says so.
4. Search for words that matter to you, and learn that they already exist at an exact place.
5. Travel there, open the book, turn to the page, and see your words on it.
6. Leave a mark: draw in the room, or post the location on the forum.
7. Follow someone else's location and find what they left.

**What each part is for**

| Part | Feeling it carries |
|---|---|
| Identical rooms, no signs | Scale and disorientation |
| Unreadable books | Makes the one readable phrase matter |
| Search | The reveal: everything is already written |
| Fast travel | Distance; the place is real, not a menu |
| Drawings and forum | Company without meeting anyone |

**The three moments to get right:** the first look over the railing, the first search result found on its page, and the first stranger's drawing. If a feature doesn't serve one of these, it can wait.

**Not in the game:** other players on screen, goals, scores, maps, inventory, enemies, falling, tutorials.

## 2. What I tested

Code is in `spikes/`. Run it with `node spikes/address-formula.js` and `node spikes/honeycomb-check.js`. Timings are from an M1 Pro, so expect slower on ordinary laptops.

| Question | Result |
|---|---|
| Can an address become a full 1,312,000-character book and back? | **Yes, exactly.** About 140 ms to open, 27 ms (Chrome's engine) to 142 ms (Safari's) to reverse |
| Does search land on the exact phrase? | **Yes.** A phrase on page 212 came back character for character |
| Is BigInt a safe base for this? | **No.** Safari's engine refuses a number this size. Firefox has a [similar cap](https://bugzilla.mozilla.org/show_bug.cgi?id=1838887) (I read about this one, but didn't run it) |
| Do the honeycomb rules hold together? | **Yes.** No violations on 9 floors × 361 rooms: types, bridges, 180° turns, and "computer within two moves" |
| Do the stairs fit? | **Only just**, and now proven in the grey-box. See section 4 |

### Change to the recommended stack: no BigInt for books

Store big floor and room numbers as base-29 digits, the same base as the book text. Nothing then needs converting, and every step is one simple pass over an array. It also removes the likely need for Rust/WebAssembly. BigInt remains fine for short addresses that players type.

The rest of the recommended stack stands.

## 3. The address-to-book formula

1. **Address to book number.** Interleave the digits of floor and both room numbers, multiply by 672, and add the book's place in the room. Numbers beyond the last unique book wrap around, so every address opens something.
2. **Scramble.** Four reversible mixing rounds (a Feistel network), so neighbouring books look unrelated.
3. **Text.** Each digit is one of the 29 characters.
4. **Search** puts the phrase at a random spot in random filler, then runs steps 3 to 1 backward.
5. **Titles** use the same scramble with a different key. This is what makes title search possible; a one-way hash of the address could not be searched.
6. **Inkblots** use a one-way 256-bit seed from the address. The drawing itself (`src/engine/inkblot.ts`) and each book's place on its shelf (`bookPlace` in `src/world/plan.ts`) are part of the world freeze.

Everything uses whole-number arithmetic only, so all browsers agree.

**Titles on spines** show faintly on books within about 3.5 m. `src/engine/titles.ts` reads the same titles as opening a book, many times faster, in a worker of its own (`src/worker/titles.worker.ts`), a few at a time from where the player is looking. `src/game/spines.ts` keeps them for the last 24 rooms. `SPINE_INK` in `src/game/paint.ts` sets how strongly they show.

> **World freeze.** Once anyone draws or shares a location, this formula can never change without breaking every saved mark. **Locked on 24 December 2026.** `src/engine/golden.json` holds known books, titles, inkblots and searches. `src/world/frozen.json` holds where drawings sit on each surface, where each book stands, how rooms join and where saved codes lead. If a freeze test fails, undo the change that caused it, never the known answers.

### Short codes need more than "phrase + seed"

A player can search, travel, walk three rooms, then copy a different book. So a code stores an **origin plus steps**:

- origin: a small address, or search type + phrase + random seed
- steps walked since: change in floor and room numbers
- wall, shelf, volume, and optional page

The game tracks origin and steps for the whole session. Short addresses copy as plain text and need no saved code. Saved codes contain the player's search phrase, and the privacy notice says so.

## 4. Space and movement

### Room dimensions (starting values)

| Part | Value | From |
|---|---|---|
| Floor to floor | 4.5 m | Rules |
| Inner wall length | **4.8 m** | Stair test |
| Stairs | 25 steps, 0.18 m rise, **0.30 m** tread, 1.1 m wide | Grey-box |
| Gateway / door width | 3 m / 2.2 m | Art |
| Bookcase | 2.6 m wide, 7 shelves of 32 | Art |
| Railing | 1.15 m | Art |
| Book spine | 8.1 cm wide, 25 cm tall | Fits 32 across the art's 2.6 m bookcase |
| Balcony depth | 1.8 m | My proposal |
| Room centre to room centre | about 21 m | My proposal |

**The stairs are the tightest part of the building.** Each flight passes over a doorway and over the flight below it. In the grey-box, with 4.8 m walls and 0.30 m treads, there is 2.04 m of headroom on the stairs, 2.32 m above the door, and 1.96 m under the landing in the corner. The player is 1.75 m tall. Longer walls lose stair headroom; shorter ones lose door clearance.

**Conflict with the art:** the 3.7 m gateway arch works outside, but the stair crosses that height inside. Keep the walk-through opening at 2.2 m high, with solid stone in the upper arch. The grey-box is built this way.

### Controls

WASD or arrows to walk, mouse to look, Space to jump, click to use, E to scribe, Esc to leave a screen, or to pause and free the mouse. Paused, there is a play button in the middle, with Privacy and reporting at the bottom. Walking speed is about 3.6 m/s. 

**On a phone or tablet:** a see-through joystick at the bottom left walks, faster the further it is pushed. Dragging anywhere else looks around, tapping a book or computer opens it, and round buttons at the bottom right, a pencil and three lines, draw and pause. There is no jump. These appear for anyone using a finger (`src/game/Touch.tsx`). A tall screen gets a taller view so it is not like looking through a slot, books can be zoomed, and phones start with less distant detail. Added to a home screen, the library opens without the browser around it (`public/manifest.webmanifest` and the tags in `index.html`).

### Fast travel

**Nearby places are reached directly** (changed after a playtest, 24 December 2026). If walking there at speed takes about 12 seconds or less, the player takes the quickest real route, with no fade and no random turns: `direct` in `src/world/route.ts`. That covers about 4 floors up or down, or a few rooms across. Flat ground is taken at 5 times walking pace and stairs at 1.7 times, and the view never turns faster than 230 degrees a second, because full speed (30 m/s) spins the view on stairs.

**Everywhere else**, follow the six steps in the rules. Both halves follow planned routes along real floors, bridges and stairs (`src/world/route.ts`). The arrival route is worked out backward from the book, so it always ends in exactly the right place. Prepare the destination during the fade. Where the device asks for **reduced motion**, use only the fade, since 10× speed with no control will make some people sick.

## 5. Rendering

About 840 rooms, or 560,000 books, fall within the 70 m view, so detail drops with distance.

| Distance | What is drawn |
|---|---|
| To 24 m | Everything: real books, lattice railings, brackets, tile ends, drawings nearby |
| 24 to 45 m | Simple railings, brackets and lamps; bookcases as a pattern of spines |
| 45 to 70 m | Outline, eaves, arches and lamps, fading to black |

- **Light is worked out once.** Every room is the same, so `src/light/bake.ts` traces the light of one room (12 amber lanterns, one olive room lantern, shadows and bounced light) and saves it in `light.png` and `corners.bin`. No lamp is calculated while playing.
- **After changing any shape, run `npm run light`** (about 3 minutes). A unit test fails if the saved light no longer matches the building.
- The shapes are in `src/world/parts.ts`. Base colours are in `src/world/materials.ts`, copied from the art direction. Stone joints, wood grain and tiles are drawn by `src/game/paint.ts`, which also sets the strength and colour of each kind of lamp; those can be changed without redoing the light.
- Every part is drawn as instances: the whole view takes about 15 draw calls.
- The player stays near 0,0,0 and the world moves.
- **Slow computers:** if the frame rate stays under 40, `src/game/Pace.tsx` lowers sharpness first, then distant detail. Target: 60 fps on a recent laptop, 30 fps on a five-year-old one with integrated graphics.
- **Differences from the art boards:** the arch stands out from the wall instead of the wall being set back inside it, and the pale strips beside each arch are left out. Both keep more bare stone for drawing.

**Dust:** fine specks drift in the air within about 6 metres of the player, tinted by the lamps (`src/game/Dust.tsx`). They fade out in fast travel.

**Sound** is made in the browser by `src/game/sound.ts`, with no audio files: hard footsteps on cold concrete that echo outside and quicken to a run in fast travel (at most 4.4 a second), a low wind in the void, a faint lantern hum indoors, books, pages, drawing, and an old desktop computer starting up (switch, fan, beep, floppy drive, hard disk). It is off on every visit until the player clicks the speaker in the top left. Once on, it plays on an iPhone even with the silent switch on, rests while the game is hidden, and comes back afterwards.

## 6. Computers, books and scribing

**Computer:** a loading bar fills for 2 seconds under the Eutaxia logo (`src/game/logo/`), then the desktop opens with Search, Forum and About, which explains the library and its controls (`src/game/About.tsx`). "You are here" is always visible, with a copy button: long addresses are shortened on screen, so they are copied as a code. Only the forum asks for a login name. Its message box stays at the top while the latest 20 posts, each with its date and time, scroll beneath. Three search fields: text, title, and address or code. Lowercase input is converted to capitals. Phrases are limited to one page (3,200 characters). Long addresses show their first and last digits.

**Book:** slides out when aimed at, then cover (page 0), then pages 1 to 410. Left and right arrows stand either side of the book, or beside the page number on a narrow screen. The arrow keys and a click on the page also turn it. Generate the text in a Web Worker as soon as the cover opens, so page 1 is ready on the next click. A searched phrase is highlighted until its book is put back. The Anglishize switch picks out real English words on every page, longer ones more strongly: `src/engine/english.ts` finds them, using short everyday words chosen by hand (`src/engine/words/short.ts`) and Webster's Second, which is in the public domain (`long.txt`, about 500 KB, fetched only when the switch is first used). Add a "go to page" control: reaching page 212 by clicking is not reasonable, and search results depend on it.

**Scribing:** players can draw on inner walls, floors, balconies, bridges, ceilings, desks (the top and every side) and the bare stone of the outer walls. The front of each carved arch counts too, but not its underside. Bookcases, stairs, railings, columns, computers, timber and lanterns cannot be drawn on. Lines are about 11 mm wide, from half to one and a half times that: a pen's pressure sets the width, or without one the speed, slow being thicker (`src/world/nib.ts`, after the method of perfect-freehand). Both ends taper. While drawing, each movement adds only its own stretch to the picture (`src/game/liveInk.ts`), so long drawings do not slow down. Finished lines are saved every 30 seconds, and at once if the page is hidden or closed, without telling the player. Widths are saved beside the points, and drawings from before this have none and stay even. Lines carry on across edges and round corners; each surface's part is saved separately. Strokes are saved as points on a named surface, to the nearest 2 mm, not as images. They cannot change format after launch. Marks show on every room within 45 m, up to 9 floors away (`src/game/Drawings.tsx`). From 24 m, lines are simpler and slightly thicker, or they would be too thin to see, and marks inside rooms are left out. Rooms are asked for up to 100 at a time and only once (`GET /around`), without the inner walls of far ones, so walking costs one request a room; far ones are looked at again after 10 minutes. Each line takes about two corners a point (`addInk`). New drawings are added to a room's picture without redrawing it, for at most 4 ms a frame, and fade in (`src/game/inkMesh.ts`). A trip asks for the rooms at its end as soon as it starts, so they are ready on arrival. Tested with ten times the drawings of the busiest place on 29 December 2026 (11,800 in view). Close by, others' marks arrive within about 7 minutes: Vercel keeps each room for 5, and open games ask every 2.5. Each mark takes its colour from what it is on: dark brown on sandstone, pale stone on floors and ceilings, light brown on walnut. This replaces the soot and chalk of the art direction, and the colours can still change because they are not saved with drawings (`PENS` in `src/world/strokes.ts`).

Two gaps in the rules that I've filled:

- **Who owns a bridge?** It touches two rooms. Every bridge joins two rooms facing opposite ways, so it always belongs to the one with the "+" facing.
- **Who owns the wall of a stairwell?** Each room owns its own walls, and the edge of its floor that shows beside the stairs counts as the bottom of its wall (heights from -0.3 m to 0). So a line can run from one storey to the next without a break.
- **Who owns a balcony ceiling?** The room you are standing in, not the one above.

## 7. Saved data and API

| Table | Holds |
|---|---|
| `drawings` | room key (`roomKey` in `src/engine/fingerprints.ts`), surface, strokes, widths (empty for the first drawings), created time, hidden flag |
| `posts` | name, message, created time, hidden flag |
| `short_codes` | code, origin, steps, book, page |

| Endpoint | Notes |
|---|---|
| `GET /drawings?rooms=` | The rooms around a player in one request, cached on the CDN for 5 minutes. Says so if there is too much for one reply |
| `GET /around` | What is new in up to 100 rooms, whole or only their outsides, in replies of up to 500 drawings. Cached for 5 minutes |
| `GET /rooms/:key/drawings` | One crowded room, in pages. Cached the same way |
| `POST /drawings` | Size cap, rate limit |
| `GET /posts`, `POST /posts` | Loaded in pages at login, length cap, rate limit |
| `GET /codes/:code`, `POST /codes` | Codes never change, so cache them for a long time |
| `GET /admin/recent` | Private. Lists recent posts or drawings, including hidden ones |
| `POST /admin/hide` | Private. Hides or restores a drawing or post. Needs a secret kept only in Vercel's settings. Cached drawings can stay visible for up to 5 minutes |

A player's own marks show at once from local memory. Rate limits use a short-lived hash of the IP address, since there are no accounts. Everything players write is shown as plain text, never as HTML.

## 8. Decisions made (24 December 2026)

| # | Decision | Chosen |
|---|---|---|
| 1 | Private removal tool | **Yes.** An admin-only "hide" switch for drawings and posts. No filters or visible moderation |
| 2 | Starting area | **Floors ±20, rooms ±200** |
| 3 | Book covers | **The art's three colours**: about 5 cream to 3 ochre to 2 brown, fixed by each book's address. Each is bound in linen, worn leather, carved sandstone, old vellum, or linen with the library's arch pressed into it (`src/worker/binding.ts`), also fixed by its address. Marbled paper was tried and dropped |

These replace three lines in the rules doc: no private deletion tool, the ±1,000,000 starting range, and light grey covers. Fast travel to nearby places also differs from the rules doc, which starts every trip in a random direction (see Fast travel). So do login, which is now only for the forum, and drawing, which now includes the outer walls.

**About the starting area.** At ±1,000,000 there are 8 billion billion starting rooms. Even with 10,000 marked rooms, about 1 in 800 trillion has a mark, so nobody will ever stumble on one. At ±20 and ±200 there are 6.6 million rooms, and about 1 in 660 is marked. That is still rare, but a long walk could find one. The library stays endless either way.

## 9. Build order

**Where things stand:** stages 1 to 5 are built. Stage 6 is ready up to the point where accounts are needed. Nothing is online yet.

The walkable grey library is in `src/world/` (shape and walking) and `src/game/` (picture and controls). Room dimensions live in one file, `src/world/plan.ts`, which both the picture and the collisions use. Add `?debug` to the address for a readout, `?debug&at=F0 R0,0` to choose the first room, and `?bench` for the address test page.

The shared world is in `server/`. `server/app.ts` is the whole API. `npm run dev` runs it with a local database in `.data/`; delete that folder to start empty. On Vercel, `api/index.ts` runs the same code with Neon. The hide page is at `?admin`; its password is `local` on your own computer.

The address engine is in `src/engine/`, and runs in a worker in `src/worker/`. `npm run dev` starts the library. `npm test` runs the unit tests and `npm run test:browsers` plays the game in three browser engines. GitHub runs the unit tests and the browser tests that need no 3D, because its computers have no graphics card. **Run `npm run test:browsers` yourself before each release.** The known-good books for the world freeze are in `src/engine/golden.json`, and are locked.

Each stage ends with something you can try.

| Stage | Build | Done when |
|---|---|---|
| **0. Foundations** | Vite, React, TypeScript, tests, GitHub Actions, Vercel preview | An empty page deploys from a pull request |
| **1. Address engine** | Production version of the formula, titles, search, short-code origins, in a Web Worker | Round trips pass in Chrome, Safari and Firefox; a book opens in under 500 ms on an ordinary laptop |
| **2. Grey-box library** | Rooms, stairs, bridges, collision, moving world | You can walk for 10 minutes without getting stuck, and the stairs feel right |
| **3. Books and computer** | Shelves, covers, inkblots, reading, search, fast travel | You can search a phrase, travel to it and read it. **This is the first real playtest** |
| **4. Shared world** | Database, drawings, forum, short codes, limits, hide switch | Two browsers can find each other's marks |
| **5. Art and sound** | Kit of parts, materials, baked light, distance detail, quiet ambient sound | It matches the art boards and meets the frame-rate target |
| **6. Launch** | Formula freeze, load test, privacy notice, content reporting contact, hosting plan | Outside players complete the loop unaided |

**Going online**

1. Import the GitHub repository into Vercel. Leave the build settings alone.
2. Add `RATE_LIMIT_SECRET`, `ADMIN_SECRET` and `VITE_CONTACT` (see `.env.example`) for Production.
3. In the Vercel project, open Storage and add a Neon database in the same region as the functions. Connect it to Production only, so previews never touch the real library. This fills in `DATABASE_URL`.
4. Deploy again. Each public deploy first creates or updates the tables, and stops with an explanation if the database or `VITE_CONTACT` is missing.
5. Check that the forum, a drawing and a short code work on the deployed site, and that `x-vercel-cache` says `HIT` on the second identical `/api/drawings?rooms=` request.
6. Before telling anyone about it, run `npm run load -- https://the-live-address`. It only reads, but it uses roughly 16,000 requests of the monthly allowance. Vercel normally puts previews behind a login, which this test cannot pass.
7. In Vercel's firewall, add a rate limit on `/api/` of 300 requests a minute per IP address. The server's own limits only cover saving. Add it after the load test, which it would block.
8. Watch five new players try it without help.

**Load test** (`npm run load`, 24 December 2026, M1 Pro, database inside the same program, 200,000 drawings): about 1,000 requests a second with no failures, at 10, 50 and 200 at once. The slowest 5% took over 318 ms at 200 at once. The live site on the same day: 976 requests a second at 50 at once, typically 49 ms and 67 ms for the slowest 5%, with no failures. At 200 at once from one computer, Vercel's attack protection blocked the tester, so that step now only runs locally.

**Hosting plan** (allowances read on 24 December 2026)

| | Free allowance each month | At the limit |
|---|---|---|
| Vercel Hobby | 1,000,000 requests, 1,000,000 function calls, 100 GB | The site can be paused, for up to 30 days or until fixed by hand |
| Neon Free | 100 compute hours, 1 GB stored, 5 GB sent | The database stops until the next month. A full 1 GB blocks new saves |

A player walking without stopping makes about 540 requests an hour, so Vercel's free plan covers very roughly 1,800 hours of play a month. Neon's free plan covers about 400 hours of being awake at its smallest size, and it sleeps after 5 quiet minutes. Hobby is for personal, non-commercial use. Start free; move to Vercel Pro ($20 a month) and Neon's pay-as-you-go plan before any public announcement.

**Counting players.** `src/count.ts` counts each opening of the library on the live site with Vercel Web Analytics, which must be switched on in the Vercel project. The private pages, `?debug` and local copies are not counted. It uses no cookies, and forgets who is who every 24 hours, so someone who returns on another day counts again. Free up to 50,000 openings a month, showing the last month. If that runs out, only the counting pauses.

**Reports and removal.** The privacy notice, reached from the paused screen, gives the contact address. Hide things at `?admin`. Hiding keeps the row; to erase it for good, run `delete from drawings where id = …` (or `posts`, or `short_codes where code = '…'`) in Neon's console. Codes can stay in Vercel's cache after that, so clear it too.

The privacy notice is `src/game/Notice.tsx`. Update it whenever what is saved changes. It is written to match the code, and has not been checked by a lawyer.

Stage 1 comes first because every other system depends on addresses. Stage 2 comes before art because the stairs may change the room's dimensions.

**Main risks**

| Risk | Response |
|---|---|
| Players leave before finding a computer | Watch five new players at stage 3. Adjust the start before adding any hints |
| Forum fills with spam | Rate limits and caps from the first day it is public |
| Weak laptops struggle | Test on one from stage 2, not stage 5 |
| Formula changes after launch | World freeze, tested automatically |

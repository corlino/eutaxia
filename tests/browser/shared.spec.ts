import { expect, test, type Page } from '@playwright/test';
import { openComputer, openForum } from './players.ts';

/** Engines share one test server, so each draws far from the others. Marks one floor away are in view. */
const FLOORS: Record<string, number> = { chromium: 100, firefox: 200, webkit: 300 };

async function enter(page: Page, address: string, view = 'yaw=1&pitch=-1.1') {
  await page.goto(`/?debug&at=${address}&${view}`);
  await expect(page.getByTestId('readout')).toContainText('fps');
}

async function scribble(page: Page) {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2 - 100, height / 2 - 60);
  await page.mouse.down();
  await page.mouse.move(width / 2, height / 2 + 40, { steps: 8 });
  await page.mouse.move(width / 2 + 100, height / 2 - 60, { steps: 8 });
  await page.mouse.up();
}

test('one player finds what another drew, and it stays after reloading', async ({ browser }, info) => {
  const room = `F${FLOORS[info.project.name]} R1,0`;
  const ana = await (await browser.newContext()).newPage();
  const ben = await (await browser.newContext()).newPage();
  await enter(ana, room);
  await expect(ana.getByTestId('readout')).toContainText('drawings: 0');
  await ana.keyboard.press('e');
  const done = ana.getByRole('button', { name: 'Done' });
  await expect(done).toBeVisible();

  // Scribing holds the player still.
  const position = async () => (await ana.getByTestId('readout').textContent())!.split('\n')[3];
  const before = await position();
  await ana.keyboard.down('w');
  await ana.waitForTimeout(700);
  await ana.keyboard.up('w');
  expect(await position()).toBe(before);

  await scribble(ana);
  const saved = ana.waitForResponse((r) => r.url().endsWith('/api/drawings'));
  await done.click();
  expect((await saved).status()).toBe(201);
  await expect(ana.getByTestId('readout')).toContainText('drawings: 1');

  await enter(ben, room);
  await expect(ben.getByTestId('readout')).toContainText('drawings: 1');
  await ana.reload();
  await expect(ana.getByTestId('readout')).toContainText('drawings: 1');
  // Another room has none of it.
  await enter(ben, `F${FLOORS[info.project.name]! + 10} R1,0`);
  await expect(ben.getByTestId('readout')).toContainText('drawings: 0');
});

test('a drawing made while the server is away is kept and saved later', async ({ page }, info) => {
  test.setTimeout(90_000);
  await enter(page, `F${FLOORS[info.project.name]! + 20} R1,0`);
  await expect(page.getByTestId('readout')).toContainText('drawings: 0');
  await page.route('**/api/drawings', (route) => route.abort());
  await page.keyboard.press('e');
  await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
  await scribble(page);
  await page.keyboard.press('e');
  await expect(page.getByRole('alert')).toContainText('Your drawing is not saved yet.');
  await page.unroute('**/api/drawings');
  await expect(page.getByRole('alert')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('readout')).toContainText('drawings: 1');
});

test('posts and codes reach other players, and the hide page removes a post', async ({ browser }, info) => {
  test.setTimeout(120_000);
  const engine = info.project.name;
  const [ana, ben, admin] = await Promise.all([1, 2, 3].map(async () => (await browser.newContext()).newPage()));

  const errors = await openComputer(ana!, true);
  await ana!.getByRole('button', { name: 'Search' }).click();
  await ana!.getByRole('textbox').fill(`meet me here ${engine}`);
  await ana!.getByRole('button', { name: 'Search' }).click();
  const address = await ana!.getByTestId('result').getByRole('heading').textContent();
  const saved = ana!.waitForResponse((r) => r.url().endsWith('/api/codes'));
  await ana!.getByTestId('result').getByRole('button', { name: /copy/i }).click();
  const { code } = (await (await saved).json()) as { code: string };
  await ana!.getByRole('button', { name: 'Close' }).click();
  await openForum(ana!, 'Ana');
  const message = `<b>${engine}</b> look at ${code.slice(0, 4)}-${code.slice(4)}`;
  await ana!.getByLabel('Message').fill(message);
  await ana!.getByRole('button', { name: 'Post' }).click();
  await expect(ana!.getByRole('listitem').filter({ hasText: engine })).toContainText(message);
  expect(errors).toEqual([]);

  await openComputer(ben!, true);
  await openForum(ben!, 'Ana');
  // Shown exactly as typed, never as HTML.
  await expect(ben!.getByRole('listitem').filter({ hasText: engine })).toContainText(message);
  await ben!.getByRole('button', { name: 'Close' }).click();
  await ben!.getByRole('button', { name: 'Search' }).click();
  await ben!.getByLabel('Address or code').check();
  await ben!.getByRole('textbox').fill(`${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase());
  await ben!.getByRole('button', { name: 'Find' }).click();
  await expect(ben!.getByTestId('result').getByRole('heading')).toHaveText(address!);

  await admin!.goto('/?admin');
  await admin!.getByLabel('Password').fill('wrong');
  await admin!.getByRole('button', { name: 'Open' }).click();
  await expect(admin!.getByRole('alert')).toHaveText('Wrong password.');
  await admin!.getByLabel('Password').fill('local');
  await admin!.getByRole('button', { name: 'Open' }).click();
  await admin!.getByTestId('item').filter({ hasText: engine }).getByRole('button', { name: 'Hide' }).click();
  await expect(admin!.getByTestId('item').filter({ hasText: engine }).getByRole('button', { name: 'Restore' })).toBeVisible();
  await openComputer(ben!, true);
  await openForum(ben!, 'Ben');
  await expect(ben!.locator('section').getByRole('status')).not.toHaveText('Loading…');
  await expect(ben!.getByRole('listitem').filter({ hasText: engine })).toHaveCount(0);
});

test('a line carries on round a corner, and is saved on both walls', async ({ page }, info) => {
  // Facing a corner of the room. From further back a stair hides it, and from nearer the line would start beside it.
  await enter(page, `F${FLOORS[info.project.name]! + 60} R1,0`, 'yaw=1.05&pitch=0&x=-2.34&z=-1.34');
  await expect(page.getByTestId('readout')).toContainText('drawings: 0');
  await page.keyboard.press('e');
  await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
  const { width, height } = page.viewportSize()!;
  const sent: { surface: string; strokes: number[][]; widths: number[][] }[] = [];
  page.on('request', (request) => request.method() === 'POST' && sent.push(request.postDataJSON() as (typeof sent)[number]));
  await page.mouse.move(width * 0.3, height * 0.4);
  await page.mouse.down();
  await page.mouse.move(width * 0.7, height * 0.4, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.press('e');
  await expect.poll(() => new Set(sent.map((each) => each.surface)).size).toBeGreaterThan(1);
  // Every point has its width, and the line is as thick on one side of the corner as on the other.
  for (const { strokes, widths } of sent) expect(widths.map((each) => each.length * 2)).toEqual(strokes.map((each) => each.length));
  const corner = sent.map(({ strokes, widths }) => widths.flat()[strokes.flat().findIndex((n, i) => i % 2 === 0 && Math.abs(n) === 1200) / 2]!);
  expect(corner[0], JSON.stringify(sent)).toBeGreaterThan(20);
  expect(Math.abs(corner[0]! - corner[1]!)).toBeLessThanOrEqual(1);
});

test('drawings show on other towers, floors away, without asking for the same rooms twice', async ({ page, request }, info) => {
  const floor = FLOORS[info.project.name]! + 110;
  const asked: string[][] = [];
  page.on('request', (each) => {
    const { pathname, searchParams } = new URL(each.url());
    if (pathname === '/api/around') asked.push(['rooms', 'outside'].flatMap((name) => searchParams.get(name)?.split(',') ?? []));
  });
  // Three floors down on the next tower: its own requests name it first, among the nearest rooms.
  await enter(page, `F${floor - 3} R2,0`);
  await expect.poll(() => asked.length).toBeGreaterThan(2);
  const around = asked.splice(0).flat();
  await enter(page, `F${floor} R1,0`);
  await expect(page.getByTestId('readout')).toContainText('drawings: 0, further off: 0');
  await expect.poll(() => asked.length).toBe(4);
  expect(new Set(asked.flat()).size).toBe(asked.flat().length);
  const near = new Set(asked[0]);
  const far = asked.slice(1).flat().find((room) => around.includes(room) && !near.has(room))!;
  const reply = await request.post('/api/drawings', { headers: { 'x-real-ip': `${info.project.name}-far` }, data: { room: far, surface: 'outer-1', strokes: [[-900, 700, -700, 900]] } });
  expect(reply.status()).toBe(201);
  await page.reload();
  await expect(page.getByTestId('readout')).toContainText('drawings: 0, further off: 1');
});

test('a crowded room still shows every drawing', async ({ page, request }, info) => {
  const floor = FLOORS[info.project.name]! + 80 + info.repeatEachIndex * 1000;
  await enter(page, `F${floor} R1,0`);
  await expect(page.getByTestId('readout')).toContainText('drawings: 0');
  // Learn the room's saved name from the game's own requests, then fill the rooms in view past one reply.
  // The closest nine are asked for by themselves. Requests for others from the first visit can still be on their way.
  const asked = page.waitForRequest((each) => each.url().includes('/api/around?rooms=') && new URL(each.url()).searchParams.get('rooms')!.split(',').length === 9);
  await page.reload();
  const [first, second] = new URL((await asked).url()).searchParams.get('rooms')!.split(',');
  for (let i = 0; i < 101; i++) {
    const reply = await request.post('/api/drawings', { headers: { 'x-real-ip': `${info.project.name}-${info.repeatEachIndex}-${i % 2}` }, data: { room: i % 2 ? first : second, surface: 'floor', strokes: [[i, 0, i, 200]] } });
    expect(reply.status()).toBe(201);
  }
  await page.reload();
  await expect(page.getByTestId('readout')).toContainText('drawings: 101, further off: 0, waiting: 0');
});

test('a trip asks for the drawings where it is going long before it gets there', async ({ page }, info) => {
  const floor = FLOORS[info.project.name]! + 1140;
  await openComputer(page, false);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByLabel('Address or code').check();
  await page.getByRole('textbox').fill(`F${floor} R1,0`);
  await page.getByRole('button', { name: 'Find' }).click();
  const go = page.getByRole('button', { name: 'Go to location' });
  await expect(go).toBeVisible();
  const asked = page.waitForRequest((each) => each.url().includes('/api/around?'));
  await go.click();
  await asked;
  await expect(page.getByTestId('readout')).toContainText('leaving', { timeout: 2000 });
});

test('lines are saved while the player goes on drawing, and when they leave without finishing', async ({ browser }, info) => {
  test.setTimeout(90_000);
  const room = `F${FLOORS[info.project.name]! + 1170} R1,0`;
  const ana = await (await browser.newContext()).newPage();
  await enter(ana, room);
  await ana.keyboard.press('e');
  const done = ana.getByRole('button', { name: 'Done' });
  await expect(done).toBeVisible();
  const saves: number[] = [];
  ana.on('response', (each) => each.request().method() === 'POST' && saves.push(each.status()));
  await scribble(ana);
  expect(saves).toEqual([]);
  await expect.poll(() => saves.length, { timeout: 35_000 }).toBe(1);
  // Nothing on the screen says so, and the pen still works.
  await expect(done).toBeVisible();
  await expect(ana.getByRole('alert')).toHaveCount(0);
  await expect(ana.getByTestId('readout')).toContainText('drawings: 1,');
  // The next line is saved at once when the page is hidden, as when a phone changes app.
  await scribble(ana);
  await ana.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => saves.length, { timeout: 5000 }).toBe(2);
  expect(saves).toEqual([201, 201]);
  // Finishing has nothing left to save.
  await done.click();
  await ana.waitForTimeout(500);
  expect(saves).toHaveLength(2);
  const ben = await (await browser.newContext()).newPage();
  await enter(ben, room);
  await expect(ben.getByTestId('readout')).toContainText('drawings: 2,');
});

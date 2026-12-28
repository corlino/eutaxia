import { expect, test } from '@playwright/test';
import { clickView, openComputer, openForum } from './players.ts';

test('search for words, travel to the book, and read them on the page', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openComputer(page, false);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('textbox').fill('someone was here before me.');
  await page.getByRole('button', { name: 'Search' }).click();
  const result = page.getByTestId('result');
  await expect(result.locator('mark').first()).toBeVisible();
  expect((await result.locator('mark').allTextContents()).join('')).toBe('SOMEONE WAS HERE BEFORE ME.');
  const address = (await result.getByRole('heading').textContent())!;
  const [, wall, shelf, volume, at] = /W(\d) · S(\d) · V(\d+) · P(\d+)$/.exec(address)!.map(Number);
  const slot = ((wall! - 1) * 7 + shelf! - 1) * 32 + volume! - 1;

  await page.getByRole('button', { name: 'Go to location' }).click();
  await expect(page.getByTestId('readout')).toContainText('leaving');
  await expect(page.getByTestId('readout')).toContainText('arriving', { timeout: 40_000 });
  await expect(page.getByTestId('readout')).toContainText(`aim: book ${slot}\n`.trim(), { timeout: 60_000 });

  await clickView(page);
  await page.getByTestId('cover').click();
  await expect(page.getByRole('spinbutton')).toHaveValue('1');
  // The site's own fonts, not whatever this computer has: 80 letters are exactly this wide in ours.
  const print = await page.getByTestId('page').evaluate(async (el) => {
    await document.fonts.ready;
    const range = document.createRange();
    range.selectNodeContents(el.firstElementChild!);
    return { loaded: [...document.fonts].map((f) => `${f.family.replaceAll('"', '')} ${f.status}`).sort(), columns: range.getBoundingClientRect().width / parseFloat(getComputedStyle(el).fontSize) };
  });
  expect(print.loaded).toEqual(['DejaVu Mono loaded', 'Gelasio loaded']);
  expect(print.columns).toBeCloseTo(80 * 0.602, 0);
  await page.getByRole('button', { name: 'Turn the page' }).click();
  await expect(page.getByRole('spinbutton')).toHaveValue('2');
  if (at! !== 2) await page.getByRole('button', { name: `Go to page ${at}` }).click();
  await expect(page.locator('mark').first()).toBeVisible();
  expect((await page.locator('mark').allTextContents()).join('')).toBe('SOMEONE WAS HERE BEFORE ME.');
  await page.getByRole('button', { name: 'Put back' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Once put back, the book no longer shows what was searched for.
  await clickView(page);
  await expect(page.getByTestId('title')).not.toBeEmpty();
  await page.getByRole('spinbutton').fill(String(at));
  await expect(page.getByTestId('page')).toContainText(/\w/);
  await page.waitForTimeout(500);
  await expect(page.locator('mark')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Go to page/ })).toHaveCount(0);

  // The words are still there, and Anglishize picks them out, on every page until it is turned off.
  const toggle = page.getByRole('switch', { name: 'Anglishize' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.word')).toHaveCount(0);
  const before = await page.getByTestId('page').textContent();
  await toggle.click();
  await expect(page.locator('.word').first()).toBeVisible();
  expect((await page.locator('.word').allTextContents()).length).toBeGreaterThan(15);
  expect(await page.getByTestId('page').textContent()).toBe(before);
  await page.getByRole('button', { name: at === 410 ? 'Previous page' : 'Next page' }).click();
  await expect(page.locator('.word').first()).toBeVisible();
  await toggle.click();
  await expect(page.locator('.word')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('go to a typed address with reduced motion, turn pages, and search rejects what books cannot hold', async ({ page }) => {
  const errors = await openComputer(page, true);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('textbox').fill('room 12');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.locator('section').getByRole('status').first()).toHaveText('Books contain only A to Z, space, period and comma.');
  await page.getByLabel('Address or code').check();
  await page.getByRole('textbox').fill('AAAA-0000');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.locator('section').getByRole('status').first()).toHaveText('No location has that code.');
  // Browsers log every missing address themselves. This one is expected.
  expect(errors.splice(0).filter((error) => !error.includes('404'))).toEqual([]);
  await page.getByRole('textbox').fill('F12 R408,-93 W2 S5 V17');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByTestId('result')).toContainText('F12 · R408,-93 · W2 · S5 · V17');
  await page.getByRole('button', { name: 'Go to location' }).click();
  await expect(page.getByTestId('readout')).toContainText('F12 · R408,-93', { timeout: 15_000 });
  await expect(page.getByTestId('readout')).toContainText('aim: book 368');
  await clickView(page);
  await expect(page.getByTestId('title')).toHaveText('OL SQBTVAJ');

  // The cover is page 0. Pages turn with the arrows on screen, the arrow keys or a page number.
  const number = page.getByRole('spinbutton');
  const back = page.getByRole('button', { name: 'Previous page' });
  const next = page.getByRole('button', { name: 'Next page' });
  await expect(page.getByTestId('binding')).toBeVisible();
  const cover = await page.getByTestId('cover').boundingBox();
  await expect(number).toHaveValue('0');
  await expect(back).toBeDisabled();
  await next.click();
  await expect(number).toHaveValue('1');
  await expect(page.getByTestId('page')).toBeVisible();
  expect(await page.getByRole('button', { name: 'Turn the page' }).boundingBox()).toEqual(cover); // opening a book does not change its size
  await page.keyboard.press('ArrowRight');
  await expect(number).toHaveValue('2');
  await back.click();
  await expect(number).toHaveValue('1');
  await number.fill('');
  await expect(page.getByTestId('page')).toBeVisible(); // emptying the box to type does not jump to the cover
  await number.fill('409');
  await number.press('ArrowRight'); // still works with the cursor in the box
  await expect(number).toHaveValue('410');
  await expect(next).toBeDisabled();
  await number.fill('0');
  await expect(page.getByTestId('cover')).toBeVisible();
  expect(errors).toEqual([]);
});

test('nearby places are reached directly, with no fade and no detour', async ({ page }) => {
  const errors = await openComputer(page, false);
  const go = async (address: string) => {
    await page.getByRole('button', { name: 'Search' }).click();
    await page.getByLabel('Address or code').check();
    await page.getByRole('textbox').fill(address);
    await page.getByRole('button', { name: 'Find' }).click();
    // Notes every room passed through and whether the screen ever darkens.
    await page.evaluate(() => {
      const seen = { rooms: [] as string[], stages: [] as string[], dark: 0 };
      Object.assign(window, { seen });
      setInterval(() => {
        const [room, about] = document.querySelector('.readout')!.textContent!.split('\n');
        if (seen.rooms.at(-1) !== room) seen.rooms.push(room!);
        for (const stage of ['leaving', 'arriving', 'direct']) if (about!.includes(stage) && !seen.stages.includes(stage)) seen.stages.push(stage);
        seen.dark = Math.max(seen.dark, Number(getComputedStyle(document.querySelector('.dark')!).opacity));
      }, 50);
    });
    await page.getByRole('button', { name: 'Go to location' }).click();
  };
  const seen = () => page.evaluate(() => (window as unknown as { seen: { rooms: string[]; stages: string[]; dark: number } }).seen);
  await go('F-2 R0,0');
  await expect(page.getByTestId('readout')).toContainText('F-2 · R0,0');
  await expect(page.getByTestId('readout')).toContainText('aim: computer', { timeout: 15_000 });
  expect(await seen()).toEqual({ rooms: ['F0 · R0,0', 'F-1 · R0,0', 'F-2 · R0,0'], stages: ['direct'], dark: 0 });

  await clickView(page);
  await expect(page.getByTestId('here')).toHaveText('You are here: F-2 · R0,0');
  await go('F-1 R1,0 W2 S5 V17');
  await expect(page.getByTestId('readout')).toContainText('aim: book 368', { timeout: 15_000 });
  await expect(page.getByTestId('readout')).toContainText('F-1 · R1,0');
  expect(await seen()).toMatchObject({ stages: ['direct'], dark: 0 });
  await clickView(page);
  await expect(page.getByTestId('title')).toBeVisible();
  expect(errors).toEqual([]);
});

test('titles appear on the spines of books close by, and not from across the room', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  // In front of a bookcase, looking at it.
  await page.goto('/?debug&at=F0 R1,0&x=2.692&z=4.862&yaw=0.413&pitch=-0.217');
  await expect(page.getByTestId('readout')).toContainText('aim: book');
  await expect(page.getByTestId('readout')).toContainText(/titles: \d{2,}/, { timeout: 15_000 });
  // In the middle of the room, no spine can be read.
  await page.goto('/?debug&at=F0 R1,0');
  await expect(page.getByTestId('readout')).toContainText('titles: 0');
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('readout')).toContainText('titles: 0');
  expect(errors).toEqual([]);
});

test('the computer takes about two seconds to start, and only the forum needs a name', async ({ page }) => {
  await page.goto(`/?debug&at=F0 R0,0&yaw=${Math.PI}&pitch=-0.42`);
  await expect(page.getByTestId('readout')).toContainText('aim: computer');
  await clickView(page);
  await expect(page.getByRole('progressbar', { name: 'Starting' })).toBeVisible();
  expect(await page.getByRole('img', { name: 'Eutaxia' }).evaluate((logo: HTMLImageElement) => logo.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Search' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Search' })).toBeVisible({ timeout: 3500 });
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByLabel('Name')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).click();
  await openForum(page, 'Tester');
  await expect(page.getByLabel('Message')).toBeVisible();
  // Still logged in after using the desktop.
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Forum' }).click();
  await expect(page.getByLabel('Message')).toBeVisible();
});

test('your location can be copied from the top of the computer, however long it is', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openComputer(page, true);
  const top = page.locator('header');
  // The note shows what was copied, or what to copy where the browser blocks the clipboard.
  await top.getByRole('button', { name: 'Copy location' }).click();
  await expect(top.getByRole('status')).toContainText('F0 · R0,0');

  // A room reached from a search has an address too long to show, so it is copied as a code.
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('textbox').fill('a far away place');
  await page.getByRole('button', { name: 'Search' }).click();
  const heading = page.getByTestId('result').getByRole('heading');
  const shown = (await heading.textContent())!;
  expect(shown).toContain('…');
  const copied = page.waitForResponse((r) => r.url().endsWith('/api/codes'));
  await page.getByTestId('result').getByRole('button', { name: 'Copy location' }).click();
  const { code } = (await (await copied).json()) as { code: string };

  await page.getByLabel('Address or code').check();
  await page.getByRole('textbox').fill(shown);
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByText('That address is shortened')).toBeVisible();
  await page.getByRole('textbox').fill(code);
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(heading).toHaveText(shown);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'About' }).click();
  await expect(page.getByRole('heading', { name: 'About Eutaxia' })).toBeVisible();
  await expect(page.getByTestId('about')).toContainText('Every room has 672 books: 3 walls of 7 shelves, with 32 books on each shelf. Every book has 410 pages, and every page has 40 lines of 80 characters.');
  await expect(page.getByTestId('about')).toContainText('WASD');
  expect(errors).toEqual([]);
});

test('forum posts show their time and scroll beneath a message box that stays put', async ({ page }) => {
  const at = '2026-12-25T12:34:00.000Z';
  await page.route('**/api/posts*', (route) => route.fulfill({ json: { posts: Array.from({ length: 20 }, (_, i) => ({ id: 99 - i, name: `Reader ${i}`, message: `Message ${i}`, at })) } }));
  await openComputer(page, true);
  await openForum(page, 'Tester');
  const first = page.getByRole('listitem').first();
  await expect(first.locator('time')).toHaveAttribute('datetime', at);
  await expect(first.locator('time')).toContainText('2026');
  await expect(page.getByText('Posting as Tester')).toBeVisible();
  const box = page.getByLabel('Message', { exact: true });
  const before = await box.boundingBox();
  const last = page.getByRole('listitem').last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(first).not.toBeInViewport();
  expect(await box.boundingBox()).toEqual(before);
  expect(await page.locator('.computer').evaluate((el) => el.scrollTop)).toBe(0);
});

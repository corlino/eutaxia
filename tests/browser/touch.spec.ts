import { devices, expect, test, type Page } from '@playwright/test';

/** A phone. Firefox cannot pretend to be one. */
const { viewport, isMobile, hasTouch, deviceScaleFactor } = devices['iPhone 13'];
test.use({ viewport, isMobile, hasTouch, deviceScaleFactor });
test.skip(({ browserName }) => browserName === 'firefox', 'Firefox cannot pretend to be a phone.');

async function enter(page: Page, at: string, view = '') {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto(`/?debug&at=${encodeURIComponent(at)}${view}`);
  await expect(page.getByTestId('readout')).toContainText('fps');
  return errors;
}

/** Drags one finger, holding it at the end for a while. */
async function drag(page: Page, target: string, from: [number, number], to: [number, number], id = 5, hold = 0) {
  await page.evaluate(async ([target, from, to, id, hold]) => {
    const element = document.querySelector(target)!;
    const send = (type: string, [x, y]: readonly number[], buttons = 1) =>
      element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons, clientX: x!, clientY: y! }));
    const frame = () => new Promise(requestAnimationFrame);
    // Only real fingers can be captured, so pretend ones have to skip it.
    element.setPointerCapture = () => {};
    send('pointerdown', from);
    for (let i = 1; i <= 8; i++) {
      send('pointermove', [from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8]);
      await frame();
    }
    await new Promise((done) => setTimeout(done, hold));
    send('pointerup', to, 0);
  }, [target, from, to, id, hold] as const);
}
const position = async (page: Page) => (await page.getByTestId('readout').textContent())!.split('\n')[3]!.split(', ').map(Number) as [number, number, number];

test('a phone can walk, look, draw and open the menu', async ({ page }) => {
  const errors = await enter(page, 'F500 R1,0', '&yaw=0&pitch=-0.6');
  const stick = (await page.getByTestId('stick').boundingBox())!;
  const middle: [number, number] = [stick.x + stick.width / 2, stick.y + stick.height / 2];
  // Pushed up, it walks forward, and stops when let go.
  await drag(page, '.stick', middle, [middle[0], middle[1] - 60], 5, 700);
  await page.waitForTimeout(700);
  const [x, , z] = await position(page);
  expect(z).toBeLessThan(-0.8);
  expect(Math.abs(x)).toBeLessThan(0.1);
  await page.waitForTimeout(700);
  expect((await position(page))[2]).toBe(z);

  // A quarter turn, then forward goes another way.
  await drag(page, 'canvas', [80, 300], [80 + Math.PI / 2 / 0.0055, 300]);
  await drag(page, '.stick', middle, [middle[0], middle[1] - 60], 5, 500);
  await page.waitForTimeout(700);
  expect((await position(page))[0]).toBeGreaterThan(0.6);

  await page.getByRole('button', { name: 'Draw' }).tap();
  await expect(page.getByTestId('hud')).toHaveCount(0);
  const saved = page.waitForResponse((r) => r.request().method() === 'POST');
  await drag(page, 'canvas', [120, 480], [250, 560]);
  await page.getByRole('button', { name: 'Done' }).tap();
  expect((await saved).status()).toBe(201);
  await expect(page.getByTestId('hud')).toBeVisible();

  await page.getByRole('button', { name: 'Menu' }).tap();
  await expect(page.getByTestId('hud')).toHaveCount(0);
  await page.getByRole('button', { name: 'Play' }).tap();
  await expect(page.getByTestId('hud')).toBeVisible();
  await expect(page.getByTestId('hud')).toHaveText(''); // the buttons are pictures only
  expect(errors).toEqual([]);
});

test('a phone can tap a computer away from the middle, and nothing runs off the screen', async ({ page }) => {
  const errors = await enter(page, 'F0 R0,0', `&yaw=${Math.PI}&pitch=-0.2`);
  await expect(page.getByTestId('hud')).toBeVisible();
  await page.touchscreen.tap(195, 470);
  await expect(page.getByTestId('here')).toHaveText('You are here: F0 · R0,0');
  const fits = () => page.evaluate(() => [...document.querySelectorAll('.computer')].every((e) => e.scrollWidth <= e.clientWidth) && document.documentElement.scrollWidth <= innerWidth);
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'About' }).tap();
  await expect(page.getByTestId('about')).toContainText('Pencil: draw');
  await expect(page.getByTestId('about')).toContainText('Add to Home Screen');
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Close' }).tap();
  await page.getByRole('button', { name: 'Search' }).tap();
  await page.getByLabel('Address or code').check();
  await page.getByRole('textbox').fill('F12 R408,-93 W2 S5 V17');
  await page.getByRole('button', { name: 'Find' }).tap();
  await expect(page.getByTestId('result')).toContainText('V17');
  expect(await fits()).toBe(true);
  expect(errors).toEqual([]);
});

test('it can be added to a home screen', async ({ page, request }) => {
  await page.goto('/');
  const manifest = (await (await request.get((await page.locator('link[rel=manifest]').getAttribute('href'))!)).json()) as { display: string; short_name: string; icons: { src: string }[] };
  expect(manifest.display).toBe('standalone');
  expect(manifest.short_name).toBe('Eutaxia');
  await expect(page).toHaveTitle('Eutaxia');
  await expect(page.locator('meta[name=apple-mobile-web-app-title]')).toHaveAttribute('content', 'Eutaxia');
  const pictures = [...manifest.icons.map(({ src }) => src), (await page.locator('link[rel=apple-touch-icon]').getAttribute('href'))!];
  for (const src of pictures) expect((await request.get(src)).headers()['content-type']).toBe('image/png');
});

test('sound on a phone ignores the silent switch, and comes back after an interruption', async ({ page }) => {
  await page.addInitScript(() => {
    // Stands in for an iPhone's setting, and keeps hold of the game's sound so the test can interrupt it.
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor() {
        super();
        Object.assign(window, { heard: this });
      }
    };
  });
  const errors = await enter(page, 'F503 R1,0');
  const readout = page.getByTestId('readout');
  const session = () => page.evaluate(() => (navigator as unknown as { audioSession: { type: string } }).audioSession.type);
  expect(await session()).toBe('auto');
  await page.getByRole('button', { name: 'Turn on sound' }).tap();
  await expect(readout).toContainText('sound: running, on');
  expect(await session()).toBe('playback');
  await page.evaluate(() => (window as unknown as { heard: AudioContext }).heard.suspend());
  await expect(readout).toContainText('sound: suspended, on');
  await page.touchscreen.tap(200, 300);
  await expect(readout).toContainText('sound: running, on');
  // Hidden, it rests. Shown again, it carries on.
  const hide = (hidden: boolean) => page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await hide(true);
  await expect(readout).toContainText('sound: suspended, on');
  await hide(false);
  await expect(readout).toContainText('sound: running, on');
  await page.getByRole('button', { name: 'Mute sound' }).tap();
  expect(await session()).toBe('auto');
  expect(errors).toEqual([]);
});

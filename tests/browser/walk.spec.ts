import { expect, test, type Page } from '@playwright/test';

async function enter(page: Page, at: string, yaw: number) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/?debug&at=${encodeURIComponent(at)}&yaw=${yaw}`);
  await expect(page.getByTestId('readout')).toContainText('fps');
  return errors;
}

test('walking out of a doorway leads over the bridge to the next room', async ({ page }) => {
  // The doorway at 240 degrees changes the second room number by -1.
  const errors = await enter(page, 'F0 R1,0', Math.PI / 6);
  await page.keyboard.down('KeyW');
  await expect(page.getByTestId('readout')).toContainText('F0 · R1,-1', { timeout: 40_000 });
  await page.keyboard.up('KeyW');
  expect(errors).toEqual([]);
});

test('an isolated room has no way out but the stairs', async ({ page }) => {
  await enter(page, 'F0 R0,0', Math.PI);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(4000);
  await expect(page.getByTestId('readout')).toContainText('F0 · R0,0\nisolated');
});

test('the library fades in by itself, and players are not told where they are', async ({ page }) => {
  await page.goto('/');
  const curtain = page.locator('.curtain');
  await expect(curtain).toHaveCSS('opacity', '1');
  await expect(curtain).toHaveCSS('opacity', '0', { timeout: 15_000 });
  await expect(page.locator('.game')).toHaveText('');
});

test('sound is off on every visit until the speaker is clicked', async ({ page }) => {
  await page.goto('/?debug&at=F0 R1,0');
  const readout = page.getByTestId('readout');
  await expect(readout).toContainText('sound: not started');
  await page.getByRole('button', { name: 'Turn on sound' }).click();
  await expect(readout).toContainText(/sound: \w+, on/);
  await page.keyboard.press('Space'); // jumps, and must not press the speaker again
  await page.waitForTimeout(700);
  await expect(readout).toContainText(/sound: \w+, on/);
  await page.getByRole('button', { name: 'Mute sound' }).click();
  await expect(readout).toContainText(/sound: \w+, off/);
  await page.getByRole('button', { name: 'Turn on sound' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Turn on sound' })).toBeVisible();
  await expect(readout).toContainText('sound: not started');
});

test('escape pauses the game and play carries on', async ({ page }) => {
  await enter(page, 'F0 R1,0', 0);
  const z = async () => Number((await page.getByTestId('readout').textContent())!.split('\n')[3]!.split(', ')[2]);
  const start = await z();
  await page.keyboard.press('Escape');
  const play = page.getByRole('button', { name: 'Play' });
  await expect(play).toBeVisible();
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1100);
  await page.keyboard.up('KeyW');
  expect(await z()).toBe(start);
  await play.click();
  await expect(play).toHaveCount(0);
  await page.keyboard.down('KeyW');
  await expect.poll(z).toBeLessThan(start - 0.5);
  await page.keyboard.up('KeyW');
});

test('privacy and reporting can be read while paused, and nothing breaks the security policy', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  const reply = await page.goto('/');
  expect(reply!.headers()['content-security-policy']).toContain("default-src 'none'");
  await expect(page.locator('canvas')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Privacy and reporting' }).click();
  await expect(page.getByRole('heading', { name: 'Report or remove something' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Play' }).click();
  await page.waitForTimeout(2500);
  expect(errors).toEqual([]);
});

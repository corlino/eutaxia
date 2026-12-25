import { expect, test, type Page } from '@playwright/test';

async function enter(page: Page, at: string, yaw: number) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/?debug&at=${encodeURIComponent(at)}&yaw=${yaw}`);
  await page.getByRole('button', { name: 'Enter' }).click();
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

test('players are not told where they are', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Enter' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/[FR]-?\d/);
});

test('sound starts with the first click and can be turned off for good', async ({ page }) => {
  await page.goto('/?debug&at=F0 R1,0');
  await expect(page.getByTestId('readout')).toContainText('sound: not started');
  await page.getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByTestId('readout')).toContainText(/sound: \w+, on/);
  await page.reload();
  await page.getByLabel('Sound').uncheck();
  await page.reload();
  await expect(page.getByLabel('Sound')).not.toBeChecked();
  await page.getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByTestId('readout')).toContainText(/sound: \w+, off/);
});

test('privacy and reporting can be read before entering, and nothing breaks the security policy', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  const reply = await page.goto('/');
  expect(reply!.headers()['content-security-policy']).toContain("default-src 'none'");
  await page.getByRole('button', { name: 'Privacy and reporting' }).click();
  await expect(page.getByRole('heading', { name: 'Report or remove something' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Enter' }).click();
  await page.waitForTimeout(2500);
  expect(errors).toEqual([]);
});

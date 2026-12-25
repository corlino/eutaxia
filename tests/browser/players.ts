import { expect, type Page } from '@playwright/test';

/** Starts in front of the computer in F0 R0,0 and turns it on. */
export async function openComputer(page: Page, calm: boolean) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto(`/?debug&at=F0 R0,0&yaw=${Math.PI}&pitch=-0.42`);
  if (calm) await page.getByLabel('Reduce motion').check();
  await page.getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByTestId('readout')).toContainText('aim: computer');
  await clickView(page);
  await expect(page.getByTestId('here')).toHaveText('You are here: F0 · R0,0');
  return errors;
}

export async function clickView(page: Page) {
  const { width, height } = page.viewportSize()!;
  const opened = page.getByRole('dialog');
  // Where the browser gives the mouse back slowly, the first click only recaptures it.
  await expect(async () => {
    if (!(await opened.isVisible())) {
      // Once the mouse is captured, moving it would turn the view away, so only press.
      if (!(await page.evaluate(() => Boolean(document.pointerLockElement)))) await page.mouse.move(width / 2, height / 2);
      await page.mouse.down();
      await page.mouse.up();
    }
    await expect(opened).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
}

export async function openForum(page: Page, name: string) {
  await page.getByRole('button', { name: 'Forum' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Log in' }).click();
}

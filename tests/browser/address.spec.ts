import { expect, test } from '@playwright/test';
import golden from '../../src/engine/golden.json' with { type: 'json' };

test.beforeEach(({ page }) => page.goto('/?bench'));

test('every browser opens exactly the same books', async ({ page }, info) => {
  const times: number[] = [];
  for (const book of golden.books) {
    await page.getByLabel('Address').fill(book.address);
    await page.getByRole('button', { name: 'Open' }).click();
    await expect(page.getByTestId('fingerprint')).toHaveText(book.text);
    await expect(page.getByTestId('title')).toHaveText(book.title);
    times.push(Number(await page.getByTestId('time').textContent()));
  }
  console.log(`${info.project.name}: opened in ${times.join(', ')} ms`);
  expect(Math.max(...times)).toBeLessThan(2000); // generous, for slow CI machines
});

test('a searched phrase is on its page', async ({ page }) => {
  await page.getByLabel('Text in a book').fill('i was here, once.');
  await page.getByRole('button', { name: 'Find text' }).click();
  await expect(page.locator('mark').first()).toBeVisible();
  expect((await page.locator('mark').allTextContents()).join('')).toBe('I WAS HERE, ONCE.');
  await expect(page.getByTestId('address')).toHaveText(/^F-?\d{4}…\d{4} · R-?\d{4}…\d{4},-?\d{4}…\d{4} · W/);
});

test('a searched title is on the cover, and bad input is explained', async ({ page }) => {
  await page.getByLabel('Title').fill('eutaxia');
  await page.getByRole('button', { name: 'Find title' }).click();
  await expect(page.getByTestId('title')).toHaveText('EUTAXIA');
  await page.getByLabel('Text in a book').fill('room 12');
  await page.getByRole('button', { name: 'Find text' }).click();
  await expect(page.getByRole('status')).toHaveText('Books contain only A to Z, space, period and comma.');
});

import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/');
});

test('applies curated light and dark theme presets without contrast warnings', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();

  await page.getByTestId('theme-preset-warm-sepia').click();
  await expect(page.getByTestId('theme-preset-warm-sepia')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  await expect(page.getByText('Some text may be hard to read')).toHaveCount(0);

  await page.getByTestId('theme-preset-midnight-slate').click();
  await expect(page.getByTestId('theme-preset-midnight-slate')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expect(page.getByText('Some text may be hard to read')).toHaveCount(0);

  // Persists across reload
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();
  await expect(page.getByTestId('theme-preset-midnight-slate')).toHaveAttribute('aria-pressed', 'true');
});

test('updates reading text size and font style and resets cleanly', async ({ page }) => {
  const firstParagraph = page.locator('.study-prose p').first();
  await expect(firstParagraph).toBeVisible();
  expect(await firstParagraph.evaluate((el) => getComputedStyle(el).fontSize)).toBe('18px');

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();

  await page.getByTestId('reader-size-large').click();
  await page.getByTestId('reader-font-book').click();

  await expect(page.locator('html')).toHaveAttribute('data-reader-size', 'large');
  await expect(page.locator('html')).toHaveAttribute('data-reader-font', 'book');

  await page.keyboard.press('Escape');
  expect(await firstParagraph.evaluate((el) => getComputedStyle(el).fontSize)).toBe('20px');
  expect(await firstParagraph.evaluate((el) => getComputedStyle(el).fontFamily)).toContain('Source Serif 4');

  // Persists after reload
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-reader-size', 'large');
  await expect(page.locator('html')).toHaveAttribute('data-reader-font', 'book');
  expect(await page.locator('.study-prose p').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('20px');

  // Reset restores defaults
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'Reset appearance to defaults' }).click();

  await expect(page.locator('html')).not.toHaveAttribute('data-reader-size');
  await expect(page.locator('html')).not.toHaveAttribute('data-reader-font');
  await page.keyboard.press('Escape');
  expect(await page.locator('.study-prose p').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('18px');
});

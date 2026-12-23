import { expect, test } from '@playwright/test';

test('the sidebar starts closed on phones so the demo answer is visible', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-banner')).toBeInViewport();
  await expect(page.getByRole('button', { name: 'New Notebook' })).not.toBeInViewport();
});

test('starting a notebook from the drawer puts the drawer away', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /sidebar/i }).first().click();
  await page.getByRole('button', { name: 'New Notebook' }).click();
  await expect(page.getByRole('button', { name: 'New Notebook' })).not.toBeInViewport();
  await expect(page.getByRole('textbox', { name: /^Ask/ }).filter({ visible: true })).toBeInViewport();
});

test('a word opens on its own on a phone, and Back returns to its sentence', async ({ page }) => {
  await page.goto('/');
  const word = page.getByTestId('term-rounding error').filter({ visible: true });
  await word.tap();
  await page.getByRole('button', { name: 'Go deeper' }).tap();
  await expect(page.getByRole('heading', { name: 'Rounding Error', exact: true })).toBeVisible();
  await expect(word).toHaveCount(0);
  await page.getByRole('button', { name: 'Back', exact: true }).tap();
  await expect(word).toBeInViewport();
});

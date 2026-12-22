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

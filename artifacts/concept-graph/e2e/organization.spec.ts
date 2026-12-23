import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/');
});

test('assigns a course folder and accent dot, persists across reload, and collapses cleanly', async ({ page }) => {
  const demoRow = page.locator('aside li', { hasText: 'Demo: Floating-Point Arithmetic' }).first();
  await demoRow.hover();
  await demoRow.getByRole('button', { name: 'Organize Demo: Floating-Point Arithmetic' }).click();

  const dialog = page.getByRole('dialog', { name: 'Organize Demo: Floating-Point Arithmetic' });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Amber accent dot').click();
  await dialog.getByLabel('Course / folder').fill('CS 370');
  await dialog.getByRole('button', { name: 'Save' }).click();

  const folderGroup = page.locator('[data-folder-group="CS 370"]');
  await expect(folderGroup).toBeVisible();
  await expect(folderGroup.locator('[data-accent-dot="amber"]')).toBeVisible();

  // Persists across reload
  await page.reload();
  const reloadedGroup = page.locator('[data-folder-group="CS 370"]');
  await expect(reloadedGroup).toBeVisible();
  await expect(reloadedGroup.locator('[data-accent-dot="amber"]')).toBeVisible();

  // Collapsing hides the notebook inside the folder, expanding shows it again
  await reloadedGroup.getByRole('button', { name: /CS 370/ }).click();
  await expect(reloadedGroup.getByTitle('Demo: Floating-Point Arithmetic')).toHaveCount(0);
  await reloadedGroup.getByRole('button', { name: /CS 370/ }).click();
  await expect(reloadedGroup.getByTitle('Demo: Floating-Point Arithmetic')).toBeVisible();
});

test('shows quick search once more than 5 notebooks exist and filters by title or folder', async ({ page }) => {
  // Search input stays hidden when <= 5 notebooks exist
  await expect(page.getByLabel('Filter notebooks')).toHaveCount(0);

  // Put demo into a named folder first
  const demoRow = page.locator('aside li', { hasText: 'Demo: Floating-Point Arithmetic' }).first();
  await demoRow.hover();
  await demoRow.getByRole('button', { name: 'Organize Demo: Floating-Point Arithmetic' }).click();
  const dialog = page.getByRole('dialog', { name: 'Organize Demo: Floating-Point Arithmetic' });
  await dialog.getByLabel('Course / folder').fill('Numerical Analysis');
  await dialog.getByRole('button', { name: 'Save' }).click();

  // Create 5 additional notebooks (6 total)
  for (let i = 0; i < 5; i += 1) {
    await page.getByRole('button', { name: 'New Notebook' }).click();
  }

  const filterInput = page.getByLabel('Filter notebooks');
  await expect(filterInput).toBeVisible();

  // Filter by folder name
  await filterInput.fill('Numerical');
  await expect(page.locator('aside li')).toHaveCount(1);
  await expect(page.getByTitle('Demo: Floating-Point Arithmetic')).toBeVisible();

  // Clear filter restores all 6 notebooks
  await page.getByRole('button', { name: 'Clear notebook filter' }).click();
  await expect(page.locator('aside li')).toHaveCount(6);
});

test('attaching a file leaves the Materials box where it was', async ({ page }) => {
  await page.getByRole('button', { name: 'New Notebook' }).first().click();
  const box = page.locator('label', { has: page.getByLabel('Add PDFs or images') });
  const before = await box.boundingBox();
  await page.getByLabel('Add PDFs or images').setInputFiles({
    name: 'diagram.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
  });
  await expect(page.getByText('diagram.png')).toBeVisible();
  expect(await box.boundingBox()).toEqual(before);
});

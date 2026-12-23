import { expect, test } from '@playwright/test';

test('the map fills in as words are opened', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Concept map' }).click();
  await expect(page.getByText('0 of 7 words explored')).toBeVisible();
  await page.getByRole('button', { name: 'machine epsilon, not opened yet' }).click();
  await expect(page.getByRole('tab', { name: 'machine epsilon' })).toHaveAttribute('aria-selected', 'true');
  // Its links reach the map once the page is there
  await expect(page.getByRole('heading', { name: 'Machine Epsilon', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Concept map' }).click();
  await expect(page.getByText('1 of 7 words explored')).toBeVisible();
  await page.getByRole('button', { name: 'machine epsilon, opened' }).hover();
  const card = page.getByTestId('map-card');
  await expect(card).toContainText('The smallest gap between 1');
  await expect(card).toContainText(/Related to .*significand/);
});

test('the map works from the keyboard', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Concept map' }).click();
  const node = page.getByRole('button', { name: 'IEEE 754, not opened yet' });
  await page.keyboard.press('Tab');
  await node.focus();
  await expect(page.getByTestId('map-card').getByRole('heading')).toHaveText('IEEE 754');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'IEEE 754' })).toHaveAttribute('aria-selected', 'true');
});

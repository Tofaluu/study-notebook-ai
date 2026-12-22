import { expect, test } from '@playwright/test';

test('the concept map shows what is left to learn and opens it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Concept map' }).click();

  await expect(page.getByText('0 of 7 opened')).toBeVisible();
  const card = page.getByTestId('map-card');
  await expect(card).toContainText('Learn next');
  const suggested = (await card.getByRole('heading').textContent())!;
  await card.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('tab', { name: suggested })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Concept map' }).click();
  await expect(page.getByText('1 of 7 opened')).toBeVisible();
  await expect(page.getByRole('button', { name: `${suggested}, opened` })).toBeVisible();
  await expect(card.getByRole('heading')).not.toHaveText(suggested);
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

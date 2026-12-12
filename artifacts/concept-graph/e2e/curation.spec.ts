import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/');
});

test('edits an AI answer inline, persists across reload, and resets to original', async ({ page }) => {
  const answerCard = page.locator('[data-answer-id]').first();
  await expect(answerCard).toBeVisible();

  await answerCard.hover();
  await answerCard.getByRole('button', { name: 'Edit answer' }).click();

  await answerCard.getByLabel('Answer title').fill('Floating-Point Rounding Summary');
  await answerCard.getByLabel('Answer content').fill('Custom takeaway: **0.1** cannot be represented exactly in binary.');

  // Preview tab renders formatted markdown before saving
  await answerCard.getByRole('button', { name: 'Preview' }).click();
  await expect(answerCard.getByText('Custom takeaway:')).toBeVisible();

  await answerCard.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Floating-Point Rounding Summary' })).toBeVisible();
  await expect(answerCard.getByText('Edited')).toBeVisible();

  // Persists across reload
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Floating-Point Rounding Summary' })).toBeVisible();

  // Reset restores original AI response
  const reloadedCard = page.locator('[data-answer-id]').first();
  await reloadedCard.hover();
  await reloadedCard.getByRole('button', { name: 'More answer actions' }).click();
  await page.getByRole('menuitem', { name: 'Reset to original' }).click();

  await expect(page.getByRole('heading', { name: 'Why 0.1 + 0.2 ≠ 0.3 in Floating Point' })).toBeVisible();
  await expect(reloadedCard.getByText('Edited')).toHaveCount(0);
});

test('adds a personal note, pins it, and filters Read Notebook by pinned chapters', async ({ page }) => {
  await page.getByRole('button', { name: 'Add note' }).click();

  const noteCard = page.locator('[data-note-id]').first();
  await expect(noteCard).toBeVisible();

  await noteCard.getByLabel('Note title').fill('Exam Formula Sheet');
  await noteCard.getByLabel('Note content').fill('Machine epsilon for IEEE 754 double is $2^{-52}$.');
  await noteCard.getByRole('button', { name: 'Save note' }).click();

  await expect(noteCard.getByRole('heading', { name: 'Exam Formula Sheet' })).toBeVisible();

  // Pin only the personal note
  await noteCard.hover();
  await noteCard.getByRole('button', { name: 'Pin note' }).click();
  await expect(noteCard.getByRole('button', { name: 'Unpin note' })).toHaveAttribute('aria-pressed', 'true');

  // Open Read Notebook and verify pinned filter
  await page.getByRole('button', { name: 'Read Notebook' }).click();
  await expect(page.getByTestId('reader-filter-all')).toContainText('All (2)');
  await expect(page.getByTestId('reader-filter-pinned')).toContainText('Pinned (1)');

  await page.getByTestId('reader-filter-pinned').click();
  await expect(page.getByRole('heading', { name: 'Exam Formula Sheet' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Why 0.1 + 0.2 ≠ 0.3 in Floating Point' })).toHaveCount(0);
});

test('hides an answer from Read Notebook and deletes a turn cleanly', async ({ page }) => {
  const answerCard = page.locator('[data-answer-id]').first();
  await answerCard.hover();
  await answerCard.getByRole('button', { name: 'More answer actions' }).click();
  await page.getByRole('menuitem', { name: 'Hide from Read Notebook' }).click();
  await expect(answerCard.getByText('Hidden from Read Notebook')).toBeVisible();

  await page.getByRole('button', { name: 'Read Notebook' }).click();
  await expect(page.getByRole('heading', { name: 'Why 0.1 + 0.2 ≠ 0.3 in Floating Point' })).toHaveCount(0);

  // Return to Chat and delete the turn
  await page.getByRole('button', { name: 'Read Notebook' }).click();
  await answerCard.hover();
  await answerCard.getByRole('button', { name: 'More answer actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete turn' }).click();

  await expect(page.locator('[data-answer-id]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Demo: Floating-Point Arithmetic' })).toBeVisible();
});

import { expect, test, type Page } from '@playwright/test';

const quiz = (page: Page) => page.getByRole('region', { name: 'Check yourself' }).locator('visible=true');

async function answer(page: Page, options: Array<string | RegExp>) {
  for (const [i, option] of options.entries()) {
    await quiz(page).getByRole('button', { name: option }).click();
    await quiz(page).getByRole('button', { name: i === options.length - 1 ? 'See result' : 'Next' }).click();
  }
}

test('checking a demo concept marks it on the map, and a retry can turn it into known', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('term-relative error').click();
  await page.getByRole('button', { name: 'Go deeper' }).click();
  await quiz(page).getByRole('button', { name: 'Start' }).click();

  await quiz(page).getByRole('button', { name: '99%' }).click();
  await expect(quiz(page)).toContainText('Not quite.');
  await quiz(page).getByRole('button', { name: /Floating-Point Lecture.pdf p. 4/ }).click();
  await expect(page.getByRole('dialog', { name: 'Floating-Point Lecture.pdf, page 4' })).toContainText('about 11%');
  await page.keyboard.press('Escape');
  await quiz(page).getByRole('button', { name: 'Next' }).click();
  await answer(page, ['The gaps between doubles grow', /^16$/]);
  await expect(quiz(page)).toContainText('2 of 3 right');

  await quiz(page).getByRole('button', { name: 'See the map' }).click();
  await expect(page.getByRole('button', { name: 'relative error, to review' })).toBeVisible();
  await expect(page.getByTestId('map-card')).toContainText('Go over again');
  await page.getByTestId('map-card').getByRole('button', { name: 'Open' }).click();

  await quiz(page).getByRole('button', { name: 'Try again' }).click();
  await answer(page, ['1%', 'The gaps between doubles grow', /^16$/]);
  await quiz(page).getByRole('button', { name: 'See the map' }).click();
  await expect(page.getByRole('button', { name: 'relative error, known' })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Concept map' }).click();
  await expect(page.getByText('1 of 7 opened · 1 known')).toBeVisible();
});

test('a new notebook opens ready for a question, whatever was on screen', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Read Notebook' }).click();
  await page.getByRole('button', { name: 'New Notebook' }).click();
  await expect(page.getByRole('textbox', { name: /^Ask/ }).filter({ visible: true })).toBeVisible();
});

test('closing a concept tab keeps its result on the map, and opening it again brings it back', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('term-relative error').click();
  await page.getByRole('button', { name: 'Go deeper' }).click();
  await quiz(page).getByRole('button', { name: 'Start' }).click();
  await answer(page, ['99%', 'The gaps between doubles grow', /^16$/]);
  await page.getByRole('button', { name: 'Close relative error' }).click();
  await page.reload();

  await page.getByRole('button', { name: 'Concept map' }).click();
  await page.getByRole('button', { name: 'relative error, to review' }).click();
  await expect(quiz(page)).toContainText('2 of 3 right');
  await expect(page.getByRole('button', { name: 'Close relative error' })).toHaveCount(1);
});

import { expect, test, type Page } from '@playwright/test';

// Looking a word up must never cost readers their place.

const word = (page: Page, term: string) => page.locator(`[data-testid$="-${term}"]`).filter({ visible: true });
const trail = (page: Page) => page.getByRole('navigation', { name: 'How you got here' });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const marked = (page: Page) => page.evaluate(() => [...(CSS.highlights.get('reading-place') ?? [])].map(String));

async function open(page: Page, term: string, from = word(page, term)) {
  await from.click();
  await page.getByRole('button', { name: 'Go deeper' }).click();
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/');
});

test('a word opens beside its sentence, and Back returns to the same spot', async ({ page }) => {
  const start = word(page, 'rounding error');
  await start.scrollIntoViewIfNeeded();
  await expect(start).toBeInViewport();
  const before = (await start.boundingBox())!.y;

  await open(page, 'rounding error');
  await expect(heading(page, 'Rounding Error')).toBeVisible();
  await expect(start).toBeInViewport();
  expect(await marked(page)).toEqual(['Each stored value carries a tiny rounding error.']);

  await open(page, 'machine epsilon', word(page, 'machine epsilon').last());
  await expect(heading(page, 'Machine Epsilon')).toBeVisible();
  await expect(trail(page).getByRole('listitem').last()).toHaveText('machine epsilon');

  // Straight to the start, skipping the page between
  await trail(page).getByRole('button', { name: 'Why 0.1 + 0.2 ≠ 0.3 in Floating Point' }).click();
  await expect(trail(page)).toHaveCount(0);
  await expect(heading(page, 'Machine Epsilon')).toHaveCount(0);
  await expect(start).toBeFocused();
  expect(Math.abs((await start.boundingBox())!.y - before)).toBeLessThan(3);
});

test('another word on the left replaces the page on the right, and no page opens twice', async ({ page }) => {
  await open(page, 'machine epsilon');
  await expect(heading(page, 'Machine Epsilon')).toBeVisible();
  await open(page, 'rounding error', word(page, 'rounding error').first());
  await expect(heading(page, 'Rounding Error')).toBeVisible();
  await expect(heading(page, 'Machine Epsilon')).toHaveCount(0);
  await expect(trail(page).getByRole('listitem')).toHaveCount(2);

  await open(page, 'machine epsilon', word(page, 'machine epsilon').last());
  await expect(page.getByRole('tab', { name: 'machine epsilon' })).toHaveCount(1);
  await expect(page.getByRole('tab', { name: 'machine epsilon' })).toHaveAttribute('aria-selected', 'true');
});

test('a citation takes the space of the page beside, and going on closes it', async ({ page }) => {
  await open(page, 'machine epsilon');
  const citation = page.getByRole('button', { name: /Quote checked/ }).filter({ visible: true }).last();
  await citation.click();
  const lecture = page.getByRole('dialog', { name: /Floating-Point Lecture/ });
  await expect(lecture).toBeVisible();
  await expect(heading(page, 'Machine Epsilon')).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(lecture).toHaveCount(0);
  await expect(word(page, 'machine epsilon')).toBeInViewport();
});

test('closing the page you went into goes back, and Escape puts a meaning away', async ({ page }) => {
  await open(page, 'machine epsilon');
  await page.getByRole('button', { name: 'Close machine epsilon' }).click();
  await expect(page.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true');

  await word(page, 'IEEE 754').click();
  await expect(page.getByRole('dialog', { name: 'What IEEE 754 means' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(word(page, 'IEEE 754')).toBeFocused();
});

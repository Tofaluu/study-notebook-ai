import { expect, test, type Page, type Route } from '@playwright/test';

// The model is mocked at the network edge: these cover everything between a question and what ends up in the notebook.

const ANSWER = {
  title: 'How TCP connections open',
  answerMarkdown: 'Both sides agree on **sequence numbers** first.\n\nThis is the three-way handshake.',
  terms: [{ term: 'sequence numbers', contextSnippet: 'agree on sequence numbers', plainDefinition: 'Labels for bytes.' }],
  sourceRefs: [],
  generatedAt: '2026-01-01T00:00:00.000Z',
};

const answerWith = (result: object) => (route: Route) => route.fulfill({ json: result });

const composer = (page: Page) => page.getByRole('textbox', { name: /^Ask/ }).filter({ visible: true });

async function ask(page: Page, question: string) {
  await composer(page).fill(question);
  await composer(page).press('Enter');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New Notebook' }).click();
});

test('an answer lands in the notebook with its terms linked, and survives a reload', async ({ page }) => {
  await page.route('**/api/study/explain', answerWith(ANSWER));
  await ask(page, 'How does TCP open a connection?');

  await expect(page.getByRole('heading', { name: ANSWER.title })).toBeVisible();
  await expect(page.getByTestId('term-sequence numbers')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: ANSWER.title })).toBeVisible();
});

test('a failed question can be retried, even after a reload, and never becomes an answer', async ({ page }) => {
  await page.route('**/api/study/explain', (route) =>
    route.fulfill({ status: 429, json: { error: 'Quota or rate limit exceeded.', code: 'rate_limited' } }));
  await ask(page, 'How does TCP open a connection?');
  await expect(page.getByRole('alert')).toContainText('Quota or rate limit exceeded.');

  await page.reload();
  await expect(page.getByRole('alert')).toContainText('This question has no answer yet');

  await page.unroute('**/api/study/explain');
  await page.route('**/api/study/explain', answerWith(ANSWER));
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: ANSWER.title })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an answer cut off partway is reported, not saved', async ({ page }) => {
  await page.route('**/api/study/explain', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(ANSWER).slice(0, 120) }));
  await ask(page, 'How does TCP open a connection?');
  await expect(page.getByRole('alert')).toContainText('Check your connection');
  await expect(page.getByRole('heading', { name: ANSWER.title })).toHaveCount(0);
});

test('an example fills the box, and a lecture added here can be summarized', async ({ page }) => {
  await page.getByRole('button', { name: 'What is an eigenvector?' }).click();
  await expect(composer(page)).toHaveValue('What is an eigenvector?');
  await expect(composer(page)).toBeFocused();
  await composer(page).fill('');
  await expect(page.getByRole('button', { name: 'Send' }).filter({ visible: true })).toBeDisabled();

  await page.getByLabel('Add a PDF or image').filter({ visible: true }).setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Add a PDF or image').filter({ visible: true }).setInputFiles({ name: 'Transport.pdf', mimeType: 'application/pdf', buffer: pdf('A SYN opens it.') });

  await page.route('**/api/study/explain', answerWith(ANSWER));
  const asked = page.waitForRequest('**/api/study/explain');
  await page.getByRole('button', { name: 'Summarize the key ideas' }).click();
  expect((await asked).postDataJSON().sources).toHaveLength(1);
  await expect(page.getByRole('heading', { name: ANSWER.title })).toBeVisible();
});

test('stopping cancels the request and gives the question back', async ({ page }) => {
  await page.route('**/api/study/explain', () => { /* never answers */ });
  const cancelled = page.waitForEvent('requestfailed', (request) => request.url().includes('/study/explain'));
  await ask(page, 'How does TCP open a connection?');
  await page.getByRole('button', { name: /Stop generating/ }).click();
  await cancelled;
  await expect(composer(page)).toHaveValue('How does TCP open a connection?');
  await expect(page.getByRole('heading', { name: 'What do you want to understand?' })).toBeVisible();
});

test('a guest without a key is offered sign-up or their own key', async ({ page }) => {
  await page.route('**/api/study/explain', (route) => route.fulfill({ status: 401, json: { error: 'No key.', code: 'missing_key' } }));
  await ask(page, 'How does TCP open a connection?');
  const card = page.getByRole('alert');
  await expect(card.getByRole('button', { name: 'Sign up free' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Add an API key' })).toBeVisible();
});

test('highlighting a passage asks a follow-up about exactly that passage', async ({ page }) => {
  await page.route('**/api/study/explain', answerWith(ANSWER));
  await ask(page, 'How does TCP open a connection?');
  const passage = page.getByText('This is the three-way handshake.');
  await passage.selectText();
  await page.getByRole('button', { name: 'Ask about this' }).click();

  let sent: { selectedText?: string } = {};
  await page.route('**/api/study/follow-ups/explain', (route) => {
    sent = route.request().postDataJSON();
    return answerWith({ ...ANSWER, title: 'Why three messages' })(route);
  });
  const dialog = page.getByRole('dialog', { name: 'Ask about selected text' });
  await dialog.getByRole('textbox').fill('Why three?');
  await dialog.getByRole('textbox').press('Enter');

  await expect(page.getByRole('heading', { name: 'Why three messages' })).toBeVisible();
  expect(sent.selectedText).toBe('This is the three-way handshake.');

  // The passage stays in view, marked, beside its answer
  await expect(passage.first()).toBeInViewport();
  expect(await page.evaluate(() => [...CSS.highlights.get('reading-place')!].map(String))).toEqual(['This is the three-way handshake.']);
});

test('text dragged over in an answer stays highlighted and can be copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/api/study/explain', answerWith(ANSWER));
  await ask(page, 'How does TCP open a connection?');
  const line = page.getByText('This is the three-way handshake.');
  await expect(line).toBeInViewport();
  // The answer is still being uncovered, which moves nothing but does take a moment
  await page.waitForTimeout(1000);
  const box = (await line.boundingBox())!;
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Ask about this' })).toBeVisible();
  await page.keyboard.press('Control+C');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('This is the three-way handshake.');
});

test('a word on a concept page shows its meaning too', async ({ page }) => {
  await page.route('**/api/study/explain', answerWith(ANSWER));
  await page.route('**/api/study/concepts/explain', answerWith({
    title: 'Sequence numbers',
    answerMarkdown: 'Each side sends an acknowledgment for what arrived.',
    terms: [{ term: 'acknowledgment', contextSnippet: '', plainDefinition: 'A reply that says data arrived.' }],
    prerequisiteTerms: ['acknowledgment'],
    sourceRefs: [],
  }));
  await ask(page, 'How does TCP open a connection?');
  await page.getByTestId('term-sequence numbers').click();
  await page.getByRole('button', { name: 'Go deeper' }).click();
  await page.getByTestId('term-acknowledgment').click();
  await expect(page.getByRole('dialog', { name: 'What acknowledgment means' })).toContainText('A reply that says data arrived.');
});

/** A one-page PDF containing one line of text. */
function pdf(text: string): Buffer {
  const content = `BT /F1 18 Tf 40 700 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${body}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}

test('an uploaded PDF is read in the browser and its page opens from a citation', async ({ page }) => {
  const line = 'A SYN carries the initial sequence number.';
  // The box used to jump down once a file was listed
  const box = page.locator('label', { has: page.getByLabel('Add a file', { exact: true }) });
  const before = await box.boundingBox();
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'Transport.pdf', mimeType: 'application/pdf', buffer: pdf(line) });
  await expect(page.getByText('Transport.pdf')).toBeVisible();
  expect(await box.boundingBox()).toEqual(before);

  await page.route('**/api/study/explain', (route) => {
    const [source] = route.request().postDataJSON().sources;
    expect(source.pages[0].text).toContain(line);
    return answerWith({
      ...ANSWER,
      sourceRefs: [{ sourceId: source.id, sourceName: source.name, pageNumber: 1, excerpt: line, verified: true }],
    })(route);
  });
  await ask(page, 'What does a SYN carry?');
  await page.getByRole('button', { name: /Transport\.pdf.*p\. 1/ }).click();
  await expect(page.getByRole('dialog', { name: 'Transport.pdf, page 1' }).locator('mark')).toHaveText(line);
  await expect(page.getByTestId('quote-mark')).toBeVisible();

  // The PDF is kept on this device, so its page still opens after a reload
  await page.reload();
  await page.getByRole('button', { name: /Transport\.pdf.*p\. 1/ }).click();
  await expect(page.getByTestId('quote-mark')).toBeVisible();
});

test('an answer keeps coming while another notebook is open', async ({ page }) => {
  let finish = () => {};
  const written = new Promise<void>((resolve) => { finish = resolve; });
  await page.route('**/api/study/explain', async (route) => {
    await written;
    await answerWith(ANSWER)(route);
  });
  await ask(page, 'How does TCP open a connection?');
  await page.getByText('Demo: Floating-Point').first().click();
  await expect(page.getByTestId('demo-banner')).toBeVisible();
  finish();
  await page.getByRole('button', { name: /How does TCP|New Session/ }).first().click();
  await expect(page.getByRole('heading', { name: ANSWER.title })).toBeVisible();
});

test('notebooks made in two browser tabs are both kept, and each tab sees the other', async ({ page, context }) => {
  await page.route('**/api/study/explain', answerWith(ANSWER));
  const other = await context.newPage();
  await other.route('**/api/study/explain', answerWith(ANSWER));
  await other.goto('/');
  await other.getByRole('button', { name: 'New Notebook' }).click();

  await ask(page, 'Alpha question');
  await expect(page.getByRole('heading', { name: ANSWER.title })).toBeVisible();
  await ask(other, 'Beta question');
  await expect(other.getByRole('heading', { name: ANSWER.title })).toBeVisible();

  const sidebar = page.getByRole('complementary');
  await expect(sidebar.getByText('Beta question')).toBeVisible();
  await page.reload();
  await expect(sidebar.getByText('Alpha question')).toBeVisible();
  await expect(sidebar.getByText('Beta question')).toBeVisible();
});

test('a failed question can still be asked again after another one', async ({ page }) => {
  await page.route('**/api/study/explain', (route) => route.fulfill({ status: 500, json: { error: 'Down.', code: 'provider_error' } }));
  await ask(page, 'First question');
  await expect(page.getByRole('alert')).toBeVisible();

  await page.unroute('**/api/study/explain');
  await page.route('**/api/study/explain', answerWith(ANSWER));
  await ask(page, 'Second question');
  await expect(page.getByRole('heading', { name: ANSWER.title })).toHaveCount(1);
  // The notebook takes its name from the question that worked
  await expect(page.getByRole('complementary').getByText('Second question')).toBeVisible();

  await page.getByRole('button', { name: 'Ask again' }).click();
  await expect(page.getByRole('heading', { name: ANSWER.title })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Ask again' })).toHaveCount(0);
});

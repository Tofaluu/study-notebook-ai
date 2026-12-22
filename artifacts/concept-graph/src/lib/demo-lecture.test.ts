// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { locateQuote } from '@workspace/study-core';
import { expect, it } from 'vitest';
import { DEMO_CONCEPTS, DEMO_SOURCE } from './demo';
import { getDemoQuiz } from './demo-quizzes';

it('every quote in the demo is on the page of the PDF it cites', async () => {
  const data = new Uint8Array(await readFile(new URL('../../public/demo-lecture.pdf', import.meta.url)));
  const pdf = await getDocument({ data, verbosity: 0 }).promise;
  expect(pdf.numPages).toBe(DEMO_SOURCE.pageCount);

  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const { items } = await (await pdf.getPage(i)).getTextContent();
    pages.push(items.map((item) => ('str' in item ? item.str : '')).join(' '));
  }
  const cited = Object.entries(DEMO_CONCEPTS).flatMap(([term, concept]) => [
    ...concept.sourceRefs,
    ...getDemoQuiz([DEMO_SOURCE], term)!.flatMap((question) => question.sourceRefs),
  ]);
  for (const { pageNumber, excerpt } of cited) expect(locateQuote(pages[pageNumber - 1], excerpt), excerpt).not.toBeNull();
});

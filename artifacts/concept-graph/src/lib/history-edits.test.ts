import { expect, it } from 'vitest';
import type { HistoryItem } from './db';
import { editItem, restoreOriginal } from './history-edits';

const answer: HistoryItem = {
  id: 'a',
  type: 'ai',
  content: 'Stacks',
  timestamp: 1,
  explanation: { title: 'Stacks', answerMarkdown: 'Last in, first out.', terms: [], sourceRefs: [] },
};

it('puts back what the AI wrote, however many times an answer was edited', () => {
  const edited = editItem(editItem(answer, 'My stacks', 'One'), 'My stacks 2', 'Two');
  expect(edited.explanation).toMatchObject({ title: 'My stacks 2', answerMarkdown: 'Two' });
  expect(restoreOriginal(edited)).toEqual(answer);
});

it('leaves an unedited answer alone', () => {
  expect(restoreOriginal(answer)).toBe(answer);
});

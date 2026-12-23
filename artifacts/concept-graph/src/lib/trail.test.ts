import { describe, expect, it } from 'vitest';
import { sentenceAround, stepInto } from './trail';

const place = (term: string) => ({ content: 'c', term, top: 100 });
const ids = (steps: Array<{ tabId: string }>) => steps.map((step) => step.tabId);

describe('stepInto', () => {
  const deep = stepInto(stepInto([], 'chat', 'a', place('a')), 'a', 'b', place('b'));

  it('grows as you go deeper, remembering where each page was left', () => {
    expect(ids(deep)).toEqual(['chat', 'a', 'b']);
    expect(deep.map((step) => step.place?.term)).toEqual(['a', 'b', undefined]);
  });

  it('swaps the page on the right when another word is opened from the one on the left', () => {
    expect(ids(stepInto(deep, 'a', 'c', place('c')))).toEqual(['chat', 'a', 'c']);
  });

  it('goes back when a word leads to a page already on the trail', () => {
    expect(stepInto(deep, 'b', 'chat', place('x'))).toEqual(deep.slice(0, 1));
  });
});

it('sentenceAround keeps decimals in one piece', () => {
  const text = 'First one. Many decimals such as 0.1 repeat forever in binary. Last.';
  const at = text.indexOf('repeat');
  const { start, end } = sentenceAround(text, at, at + 6);
  expect(text.slice(start, end)).toBe('Many decimals such as 0.1 repeat forever in binary.');
});

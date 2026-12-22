import { describe, expect, it } from 'vitest';
import type { Chat, HistoryItem } from '@/lib/db';
import { toMarkdown } from './export-markdown';
import { buildRail, compileNotebook } from './notebook';

const ref = { sourceId: 's', sourceName: 'Lecture.pdf', pageNumber: 2, excerpt: 'A stack is LIFO.' };
const answer = (id: string, title: string, over: Partial<HistoryItem> = {}): HistoryItem => ({
  id,
  type: 'ai',
  content: title,
  timestamp: 1,
  explanation: {
    title,
    answerMarkdown: `Body of ${title}`,
    terms: [{ term: 'Stack', contextSnippet: '', plainDefinition: 'Last in, first out.' }],
    sourceRefs: [ref],
    generatedAt: '',
  },
  ...over,
});
const question = (id: string, content: string): HistoryItem => ({ id, type: 'user', content, timestamp: 1 });

const chat: Chat = {
  id: 'n',
  title: 'Data structures',
  createdAt: 0,
  updatedAt: 0,
  sources: [],
  activeTabId: 'chat',
  history: [
    question('q1', 'What is a stack?'),
    answer('a1', 'Stacks'),
    question('q2', 'Secret?'),
    answer('a2', 'Hidden one', { hiddenInReader: true }),
    { id: 'n1', type: 'note', noteTitle: 'Exam tip', content: 'Draw it.', timestamp: 1, pinned: true },
    question('q3', 'Never answered'),
  ],
  tabs: [
    { id: 'chat', type: 'chat', title: 'Chat' },
    { id: 'c1', type: 'concept', title: 'LIFO', term: 'LIFO', contextSnippet: '', explanation: { title: 'LIFO', answerMarkdown: 'Last in.', prerequisiteTerms: ['Stack'], sourceRefs: [ref] } },
    { id: 'f1', type: 'follow-up', title: 'Q', selectedText: 'Body of Stacks', question: 'Why?', answerContext: '', explanation: { title: 'Because', answerMarkdown: 'It is.', terms: [], sourceRefs: [] } },
    { id: 'f2', type: 'follow-up', title: 'Q', parentId: 'c1', selectedText: 'Last in', question: 'How?', answerContext: '' },
  ],
};

describe('compileNotebook', () => {
  it('pairs questions with answers, keeps notes, and leaves out hidden and unanswered ones', () => {
    const { chapters } = compileNotebook(chat);
    expect(chapters.map((c) => [c.index, c.question, c.aiItem.explanation?.title])).toEqual([
      [1, 'What is a stack?', 'Stacks'],
      [2, undefined, 'Exam tip'],
    ]);
  });

  it('files each follow-up under the page it was asked on', () => {
    const { chapters, conceptFollowUpsMap, orphanFollowUps } = compileNotebook(chat);
    expect(chapters[0].followUps.map((f) => f.id)).toEqual(['f1']);
    expect(conceptFollowUpsMap.get('c1')?.map((f) => f.id)).toEqual(['f2']);
    expect(orphanFollowUps).toEqual([]);
  });

  it('lists each term and citation once', () => {
    const { glossaryTerms, allCitedRefs } = compileNotebook(chat);
    expect(glossaryTerms).toHaveLength(1);
    expect(allCitedRefs).toEqual([ref]);
  });

  it('can show pinned chapters only, renumbered', () => {
    expect(compileNotebook(chat, true).chapters.map((c) => [c.index, c.id])).toEqual([[1, 'n1']]);
  });

  it('gives every section its own place in the contents rail', () => {
    const ids = buildRail(compileNotebook(chat)).map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('notebook-glossary');
  });
});

it('toMarkdown writes the whole notebook in reading order, without hidden answers', () => {
  const markdown = toMarkdown(compileNotebook(chat));
  const order = ['# Data structures', '## Stacks', '### Because', '## Exam tip', '## Concept Pages', '## Glossary', '## Sources Cited'];
  const positions = order.map((heading) => markdown.indexOf(heading));
  expect(positions.every((position, i) => position > (positions[i - 1] ?? -1))).toBe(true);
  expect(markdown).not.toContain('Hidden one');
});

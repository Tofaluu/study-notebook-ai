import type { HistoryItem } from './db';

/** Changes a card's title and text. An answer keeps what the AI wrote, so it can be put back. */
export function editItem(item: HistoryItem, title: string, body: string): HistoryItem {
  if (item.type === 'note') return { ...item, noteTitle: title, content: body, editedAt: Date.now() };
  if (!item.explanation) return item;
  return {
    ...item,
    content: title,
    originalTitle: item.originalTitle ?? item.explanation.title,
    originalAnswerMarkdown: item.originalAnswerMarkdown ?? item.explanation.answerMarkdown,
    editedAt: Date.now(),
    explanation: { ...item.explanation, title, answerMarkdown: body },
  };
}

export function restoreOriginal(item: HistoryItem): HistoryItem {
  if (!item.explanation || item.originalAnswerMarkdown === undefined) return item;
  const title = item.originalTitle ?? item.explanation.title;
  return {
    ...item,
    content: title,
    originalTitle: undefined,
    originalAnswerMarkdown: undefined,
    editedAt: undefined,
    explanation: { ...item.explanation, title, answerMarkdown: item.originalAnswerMarkdown },
  };
}

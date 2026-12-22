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

/** A question with no answer before the next one: its request failed, or the page was closed before it finished. */
export function isUnanswered(history: HistoryItem[], index: number): boolean {
  if (history[index]?.type !== 'user') return false;
  return history.slice(index + 1).find((item) => item.type !== 'note')?.type !== 'ai';
}

/** What a notebook is called after its first question. */
export function titleFrom(question: string): string {
  const firstLine = question.trim().split('\n')[0];
  return (firstLine.length > 50 ? `${firstLine.slice(0, 50).trim()}...` : firstLine) || 'Untitled Session';
}

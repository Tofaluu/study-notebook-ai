import { checkResult, type MapPage } from '@workspace/study-core';
import type { Chat } from './db';

/** A notebook's pages, in the shape the concept map is built from. */
export function mapPagesOf(chat: Chat): MapPage[] {
  const chatTabId = chat.tabs.find((tab) => tab.type === 'chat')?.id ?? '';
  const pages: MapPage[] = [];

  for (const item of chat.history) {
    if (item.type !== 'ai' || !item.explanation) continue;
    pages.push({
      id: item.id,
      kind: 'answer',
      title: item.explanation.title,
      links: item.explanation.terms.map((term) => ({ term: term.term, definition: term.plainDefinition })),
    });
  }
  for (const tab of [...chat.tabs, ...(chat.closedConcepts ?? [])]) {
    if (tab.type === 'chat') continue;
    const links = !tab.explanation ? []
      : 'prerequisiteTerms' in tab.explanation ? tab.explanation.prerequisiteTerms.map((term) => ({ term }))
      : tab.explanation.terms.map((term) => ({ term: term.term, definition: term.plainDefinition }));
    pages.push({
      id: tab.id,
      kind: tab.type,
      title: tab.customName || (tab.type === 'follow-up' ? tab.question : tab.title),
      term: tab.type === 'concept' ? tab.term : undefined,
      text: tab.explanation?.answerMarkdown,
      check: tab.type === 'concept' ? checkResult(tab.quiz) : undefined,
      links,
      openedFrom: tab.parentId === chatTabId ? undefined : tab.parentId,
    });
  }
  return pages;
}

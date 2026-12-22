import type { ExplainableTerm, PageReference } from '@workspace/api-client-react';
import type { Chat, ConceptTab, FollowUpTab, HistoryItem } from '@/lib/db';
import { slugifyHeading } from '@/lib/slug';

export interface ChapterSubheading {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface CompiledChapter {
  index: number;
  id: string;
  question?: string;
  isNote?: boolean;
  aiItem: HistoryItem;
  subheadings: ChapterSubheading[];
  followUps: FollowUpTab[];
}

export interface TocRailItem {
  id: string;
  label: string;
  level: 1 | 2 | 3;
}

export function extractMarkdownSubheadings(markdown: string, prefix: string): ChapterSubheading[] {
  const lines = markdown.split('\n');
  const h2List: ChapterSubheading[] = [];
  const h3List: ChapterSubheading[] = [];
  let inCodeBlock = false;
  const seenSlugs = new Set<string>();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const h2Match = line.match(/^##\s+(.+)$/);
    const h3Match = line.match(/^###\s+(.+)$/);

    if (h2Match || h3Match) {
      const level: 2 | 3 = h2Match ? 2 : 3;
      const rawText = (h2Match ? h2Match[1] : h3Match![1])
        .replace(/[*_`~]/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim();
      const slug = slugifyHeading(rawText);
      if (!slug || seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);

      const item: ChapterSubheading = {
        id: `${prefix}-${slug}`,
        text: rawText,
        level,
      };
      if (level === 2) h2List.push(item);
      else h3List.push(item);
    }
  }

  return h2List.length > 0 ? h2List : h3List.slice(0, 12);
}

/** A notebook put in reading order: what the reader shows and both exports write out. */
export interface CompiledNotebook {
  title: string;
  updatedAt: number;
  allChapters: CompiledChapter[];
  chapters: CompiledChapter[];
  pinnedChapterCount: number;
  conceptTabs: ConceptTab[];
  followUpTabs: FollowUpTab[];
  /** Follow-ups whose answer is no longer in the notebook */
  orphanFollowUps: FollowUpTab[];
  conceptFollowUpsMap: Map<string, FollowUpTab[]>;
  glossaryTerms: ExplainableTerm[];
  allCitedRefs: PageReference[];
}

/** Pairs prompts with their answers and personal notes as chapters, skipping hidden ones, and files follow-ups under their page. */
function buildChapters(chat: Chat, conceptTabs: ConceptTab[], followUpTabs: FollowUpTab[], showPinnedOnly: boolean) {
  const builtChapters: CompiledChapter[] = [];
  let pendingUserQuestion: string | undefined;

  for (const item of chat.history) {
    if (item.type === 'user') {
      pendingUserQuestion = item.content;
    } else if (item.type === 'note') {
      if (item.hiddenInReader || !item.content.trim()) {
        pendingUserQuestion = undefined;
        continue;
      }
      const noteTitle = item.noteTitle || 'Personal note';
      const noteItem: HistoryItem = {
        ...item,
        explanation: {
          title: noteTitle,
          answerMarkdown: item.content,
          terms: [],
          sourceRefs: [],
          generatedAt: new Date(item.timestamp).toISOString(),
        },
      };
      const chapterPrefix = `notebook-chapter-${item.id}`;
      builtChapters.push({
        index: builtChapters.length + 1,
        id: item.id,
        isNote: true,
        aiItem: noteItem,
        subheadings: extractMarkdownSubheadings(item.content, chapterPrefix),
        followUps: [],
      });
      pendingUserQuestion = undefined;
    } else if (item.type === 'ai' && item.explanation) {
      if (item.hiddenInReader) {
        pendingUserQuestion = undefined;
        continue;
      }
      const titleLower = (item.explanation.title || '').trim().toLowerCase();
      const contentLower = (item.content || '').trim().toLowerCase();
      const isCancelled =
        titleLower === 'cancelled' ||
        contentLower === 'cancelled' ||
        item.explanation.answerMarkdown.includes('stopped this response');

      if (isCancelled) {
        // Discard pending user prompt and skip creating a chapter for cancelled responses
        pendingUserQuestion = undefined;
        continue;
      }

      const chapterPrefix = `notebook-chapter-${item.id}`;
      builtChapters.push({
        index: builtChapters.length + 1,
        id: item.id,
        question: pendingUserQuestion,
        aiItem: item,
        subheadings: extractMarkdownSubheadings(
          item.explanation.answerMarkdown,
          chapterPrefix
        ),
        followUps: [],
      });
      pendingUserQuestion = undefined;
    }
  }

  const byConceptParent = new Map<string, FollowUpTab[]>();
  const unattached: FollowUpTab[] = [];
  const conceptIds = new Set(conceptTabs.map((c) => c.id));

  for (const fTab of followUpTabs) {
    if (fTab.parentId && conceptIds.has(fTab.parentId)) {
      const list = byConceptParent.get(fTab.parentId) || [];
      list.push(fTab);
      byConceptParent.set(fTab.parentId, list);
      continue;
    }

    let matchedChapter = builtChapters.find((ch) => {
      const exp = ch.aiItem.explanation;
      if (!exp) return false;
      if (fTab.answerContext && fTab.answerContext.startsWith(exp.title)) return true;
      if (fTab.answerContext && fTab.answerContext === exp.answerMarkdown) return true;
      if (fTab.selectedText && exp.answerMarkdown.includes(fTab.selectedText)) return true;
      return false;
    });

    if (!matchedChapter && builtChapters.length === 1) {
      matchedChapter = builtChapters[0];
    }

    if (matchedChapter) {
      matchedChapter.followUps.push(fTab);
    } else {
      unattached.push(fTab);
    }
  }

  const pinnedCount = builtChapters.filter((ch) => ch.aiItem.pinned).length;
  const filteredChapters =
    showPinnedOnly && pinnedCount > 0
      ? builtChapters.filter((ch) => ch.aiItem.pinned).map((ch, idx) => ({ ...ch, index: idx + 1 }))
      : builtChapters;

  return {
    allChapters: builtChapters,
    chapters: filteredChapters,
    pinnedChapterCount: pinnedCount,
    orphanFollowUps: unattached,
    conceptFollowUpsMap: byConceptParent,
  };
}

/** Every defined term once, in alphabetical order. */
function buildGlossary(chapters: CompiledChapter[], followUpTabs: FollowUpTab[]): ExplainableTerm[] {
  const map = new Map<string, ExplainableTerm>();

  for (const ch of chapters) {
    for (const termObj of ch.aiItem.explanation?.terms || []) {
      const key = termObj.term.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, termObj);
      }
    }
  }

  for (const fTab of followUpTabs) {
    for (const termObj of fTab.explanation?.terms || []) {
      const key = termObj.term.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, termObj);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.term.localeCompare(b.term));
}

/** Every cited passage once, in the order it first appears. */
function collectReferences(chapters: CompiledChapter[], conceptTabs: ConceptTab[], followUpTabs: FollowUpTab[]): PageReference[] {
  const seen = new Set<string>();
  const list: PageReference[] = [];

  const addRefs = (refs?: PageReference[]) => {
    if (!refs) return;
    for (const ref of refs) {
      const key = `${ref.sourceId}:${ref.pageNumber}:${ref.excerpt.slice(0, 60)}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(ref);
      }
    }
  };

  chapters.forEach((ch) => addRefs(ch.aiItem.explanation?.sourceRefs));
  conceptTabs.forEach((ct) => addRefs(ct.explanation?.sourceRefs));
  followUpTabs.forEach((ft) => addRefs(ft.explanation?.sourceRefs));

  return list;
}

export function compileNotebook(chat: Chat, showPinnedOnly = false): CompiledNotebook {
  const conceptTabs = chat.tabs.filter(
      (t): t is ConceptTab =>
        t.type === 'concept' &&
        t.term?.toLowerCase() !== 'cancelled' &&
        t.explanation?.title?.toLowerCase() !== 'cancelled' &&
        !t.explanation?.answerMarkdown?.includes('stopped this response')
    );
  const followUpTabs = chat.tabs.filter(
      (t): t is FollowUpTab =>
        t.type === 'follow-up' &&
        t.question?.toLowerCase() !== 'cancelled' &&
        t.explanation?.title?.toLowerCase() !== 'cancelled' &&
        !t.explanation?.answerMarkdown?.includes('stopped this response')
    );
  const built = buildChapters(chat, conceptTabs, followUpTabs, showPinnedOnly);
  return {
    title: chat.title,
    updatedAt: chat.updatedAt,
    conceptTabs,
    followUpTabs,
    ...built,
    glossaryTerms: buildGlossary(built.chapters, followUpTabs),
    allCitedRefs: collectReferences(built.chapters, conceptTabs, followUpTabs),
  };
}

/** The headings shown in the contents rail. */
export function buildRail({ chapters, conceptTabs, glossaryTerms, allCitedRefs }: CompiledNotebook): TocRailItem[] {
  const items: TocRailItem[] = [];

  for (const ch of chapters) {
    items.push({
      id: `notebook-chapter-${ch.id}`,
      label: ch.aiItem.explanation?.title || 'Chapter',
      level: 1,
    });
    for (const sub of ch.subheadings) {
      items.push({
        id: sub.id,
        label: sub.text,
        level: 2,
      });
    }
    ch.followUps.forEach((fu) => {
      items.push({
        id: `notebook-followup-${fu.id}`,
        label: fu.explanation?.title || fu.question,
        level: 3,
      });
    });
  }

  conceptTabs.forEach((ct) => {
    items.push({
      id: `notebook-concept-${ct.id}`,
      label: ct.explanation?.title || ct.term,
      level: 2,
    });
  });

  if (glossaryTerms.length > 0) {
    items.push({
      id: 'notebook-glossary',
      label: `Glossary (${glossaryTerms.length})`,
      level: 1,
    });
  }

  if (allCitedRefs.length > 0) {
    items.push({
      id: 'notebook-sources',
      label: `Sources (${allCitedRefs.length})`,
      level: 1,
    });
  }

  return items;
}

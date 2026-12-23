/** Where on a page the reader stopped to look something up, so they can be brought back to it. */
export interface Place {
  /** The Markdown of the answer it is in; a chat can hold several */
  content: string;
  /** The word that was opened, in lower case, or else the passage that was asked about */
  term?: string;
  passage?: string;
  /** How far down the screen it was */
  top: number;
}

export interface Step {
  tabId: string;
  place?: Place;
}

/** The trail after opening one page from another. Opening a page already on the trail goes back to it. */
export function stepInto(steps: Step[], from: string, to: string, place?: Place): Step[] {
  if (from === to) return steps;
  const here = steps.findIndex((step) => step.tabId === from);
  const before = here === -1 ? [] : steps.slice(0, here);
  const earlier = before.findIndex((step) => step.tabId === to);
  if (earlier !== -1) return before.slice(0, earlier + 1);
  return [...before, { tabId: from, place }, { tabId: to }];
}

/** The sentence around a stretch of text. A full stop inside a number doesn't end one. */
export function sentenceAround(text: string, start: number, end: number): { start: number; end: number } {
  const before = [...text.slice(0, start).matchAll(/[.!?:]["”’)]*\s+/g)].at(-1);
  const after = text.slice(end).match(/[.!?](?=["”’)]*(\s|$))/);
  return {
    start: before ? before.index + before[0].length : 0,
    end: after ? end + after.index! + 1 : text.length,
  };
}

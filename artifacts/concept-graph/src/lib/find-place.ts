import { sentenceAround, type Place } from './trail';

const HIGHLIGHT = 'reading-place';

interface TextMap {
  text: string;
  /** Turns a position in `text` back into a position on the page */
  at: (index: number) => { node: Text; offset: number } | null;
  startOf: (node: Text) => number;
}

/** The text on the page, with each formula counted as one character. */
function textOf(root: Element): TextMap {
  const pieces: Array<{ node: Text; start: number }> = [];
  let text = '';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
    node instanceof Element
      ? node.classList.contains('katex') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
      : node.parentElement?.closest('.katex') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Text) {
      pieces.push({ node, start: text.length });
      text += node.data;
    } else {
      text += '\uFFFC';
    }
  }
  return {
    text,
    startOf: (node) => pieces.find((piece) => piece.node === node)?.start ?? 0,
    at: (index) => {
      const piece = pieces.findLast(({ start }) => start <= index);
      return piece ? { node: piece.node, offset: Math.min(index - piece.start, piece.node.length) } : null;
    },
  };
}

function rangeOf(map: TextMap, start: number, end: number): Range | null {
  const [from, to] = [map.at(start), map.at(end)];
  if (!from || !to) return null;
  const range = document.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  return range;
}

function rangeOfPlace(root: Element, place: Place): Range | null {
  if (place.term) {
    const word = root.querySelector('[data-place]');
    const block = word?.closest('p, li, td, th, blockquote, h3, h4');
    const first = word && document.createTreeWalker(word, NodeFilter.SHOW_TEXT).nextNode();
    if (!block || !first) return null;
    const map = textOf(block);
    const start = map.startOf(first as Text);
    const sentence = sentenceAround(map.text, start, start + (first as Text).length);
    return rangeOf(map, sentence.start, sentence.end);
  }
  const map = textOf(root);
  const start = place.passage ? map.text.indexOf(place.passage) : -1;
  return start === -1 ? null : rangeOf(map, start, start + place.passage!.length);
}

/** Marks the sentence without touching the page's elements. Browsers that can't still show the word itself marked. */
export function markPlace(root: Element, place: Place): (() => void) | undefined {
  const range = rangeOfPlace(root, place);
  if (!range || !('highlights' in CSS)) return undefined;
  const highlight = new Highlight(range);
  CSS.highlights.set(HIGHLIGHT, highlight);
  return () => {
    if (CSS.highlights.get(HIGHLIGHT) === highlight) CSS.highlights.delete(HIGHLIGHT);
  };
}

export function distanceDown(element: Element, rect: { top: number }): number {
  const page = element.closest('[data-page-scroll]');
  return page ? rect.top - page.getBoundingClientRect().top : 0;
}

/** Scrolls the page so the place sits where it was when the reader left it, or at least well inside the screen. */
export function returnToPlace(root: Element, place: Place) {
  const page = root.closest('[data-page-scroll]');
  const spot = root.querySelector('[data-place]') ?? rangeOfPlace(root, place);
  if (!page || !spot || page.clientHeight === 0) return;
  const wanted = Math.min(Math.max(place.top, 72), page.clientHeight * 0.55);
  page.scrollBy({ top: distanceDown(root, spot.getBoundingClientRect()) - wanted, behavior: 'instant' });
}

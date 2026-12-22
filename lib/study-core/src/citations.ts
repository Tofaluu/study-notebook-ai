export interface CitablePage {
  pageNumber: number;
  text: string;
}

export interface CitableSource {
  id: string;
  name: string;
  type?: string;
  pages: CitablePage[];
}

export interface Citation {
  sourceId: string;
  sourceName: string;
  pageNumber: number;
  excerpt: string;
  /** True when the excerpt was found on the page, false when it was not; unset when there is no text to check. */
  verified?: boolean;
}

/** Keeps letters and digits only, remembering where each came from, so spacing, quotes and symbols can't break a match. */
function fold(text: string): { folded: string; at: number[] } {
  let folded = "";
  const at: number[] = [];
  let index = 0;
  for (const char of text) {
    for (const part of char.normalize("NFKC").toLowerCase()) {
      if (/[\p{L}\p{N}]/u.test(part)) {
        folded += part;
        for (let i = 0; i < part.length; i++) at.push(index);
      }
    }
    index += char.length;
  }
  return { folded, at };
}

const MIN_QUOTE_LENGTH = 6;

/** Finds a quote in a page's text. A quote shortened with "…" matches when its pieces appear in order. */
export function locateQuote(text: string, quote: string): { start: number; end: number } | null {
  const pieces = quote
    .split(/…|\.{3,}/)
    .map((piece) => fold(piece).folded)
    .filter(Boolean);
  if (pieces.join("").length < MIN_QUOTE_LENGTH) return null;

  const page = fold(text);
  let from = 0;
  let first = -1;
  for (const piece of pieces) {
    const found = page.folded.indexOf(piece, from);
    if (found === -1) return null;
    if (first === -1) first = found;
    from = found + piece.length;
  }

  // Matching ignored punctuation, so take back the quote's own closing marks
  const end = page.at[from - 1] + 1;
  const closing = /[^\p{L}\p{N}]*$/u.exec(quote.trim())![0];
  return { start: page.at[first], end: text.startsWith(closing, end) ? end + closing.length : end };
}

/**
 * Checks the model's citations against the lectures it was given. Sources and pages that don't exist are dropped,
 * a real quote filed under the wrong page is moved to the right one, and a quote found nowhere is marked unverified.
 */
export function groundCitations(citations: Citation[], sources: CitableSource[]): Citation[] {
  const seen = new Set<string>();
  const grounded: Citation[] = [];

  for (const citation of citations) {
    const source =
      sources.find((s) => s.id === citation.sourceId) ??
      sources.find((s) => s.name.toLowerCase() === citation.sourceName.toLowerCase());
    if (!source) continue;

    const cited = source.pages.find((p) => p.pageNumber === citation.pageNumber);
    let page = cited;
    let verified: boolean | undefined;
    if (source.type !== "image") {
      const onPage = (p: CitablePage) => locateQuote(p.text, citation.excerpt) !== null;
      page = cited && onPage(cited) ? cited : (source.pages.find(onPage) ?? cited);
      verified = page ? onPage(page) : false;
    }
    if (!page) continue;

    const key = `${source.id}:${page.pageNumber}:${fold(citation.excerpt).folded}`;
    if (seen.has(key)) continue;
    seen.add(key);

    grounded.push({
      sourceId: source.id,
      sourceName: source.name,
      pageNumber: page.pageNumber,
      excerpt: citation.excerpt,
      ...(verified === undefined ? {} : { verified }),
    });
  }
  return grounded;
}

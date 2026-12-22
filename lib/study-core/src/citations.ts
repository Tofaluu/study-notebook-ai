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

/** Keeps letters and digits only, remembering where each came from, so spacing and quote styles can't break a match. */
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

/**
 * The marks between two letters or digits that change what a quote says: operators, signs and decimal points. Spacing
 * and lookalikes are evened out, since PDFs and models write them differently.
 */
function meaningOf(gap: string, before: string, after: string): string {
  const marks = gap
    .normalize("NFKC")
    .replace(/\s/g, "")
    .replace(/[-\u2010-\u2015\u2212]>/g, "→")
    .replace(/!=|=\u0338/g, "≠")
    .replace(/<=|⩽/g, "≤")
    .replace(/>=|⩾/g, "≥")
    .replace(/[\u2010-\u2015\u2212]/g, "-");
  const areDigits = /\d/.test(before) && /\d/.test(after);
  if (areDigits && gap === ".") return ".";
  // Bars, dots, asterisks and tildes are written too many ways to compare
  const kept = marks.replace(/[^\p{Sm}-]|[|~∣∼∗⋅⁄]/gu, "");
  // Between two words a dash is a hyphen or a pause
  return /^-*$/.test(kept) && !/\d/.test(before + after) ? "" : kept;
}

/** Whether a cut at `at` goes through a word or a number. Letters of scripts written without spaces don't count. */
function splitsWord(text: string, at: number): boolean {
  const [before, after] = [text.slice(Math.max(0, at - 2), at), text.slice(at, at + 2)];
  return (
    /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]$/u.test(before) && /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u.test(after)
  ) || (/\d$/.test(before) && /^[.,]?\d/.test(after)) || (/\d[.,]$/.test(before) && /^\d/.test(after));
}

/** Whether the number starting at `at` has a minus sign. */
const isNegative = (text: string, at: number) =>
  /\d/.test(text[at]) && /(?:(?:^|[\s([])[-\u2212\u2013]|[=<>≤≥≠(]\s*[-\u2212\u2013]\s*)$/.test(text.slice(Math.max(0, at - 12), at));

/** Finds a quote in a page's text. A quote shortened with "…" matches when its pieces appear in order. */
export function locateQuote(text: string, quote: string): { start: number; end: number } | null {
  const pieces = quote
    .split(/…|\.{3,}/)
    .map((piece) => ({ piece, ...fold(piece) }))
    .filter(({ folded }) => folded);
  const gapAfter = (source: string, { folded, at }: { folded: string; at: number[] }, i: number) => {
    if (i + 1 >= at.length || at[i] === at[i + 1]) return "";
    const width = String.fromCodePoint(source.codePointAt(at[i])!).length;
    return meaningOf(source.slice(at[i] + width, at[i + 1]), folded[i], folded[i + 1]);
  };
  const weight = pieces.reduce((sum, quoted) => sum + quoted.at.reduce((n, _, i) => n + 1 + gapAfter(quoted.piece, quoted, i).length, 0), 0);
  if (weight < MIN_QUOTE_LENGTH) return null;

  const page = fold(text);

  let from = 0;
  let first = -1;
  for (const [index, { piece, folded, at }] of pieces.entries()) {
    const isLast = index === pieces.length - 1 && !/(?:…|\.{3})\W*$/.test(quote);
    const saysTheSame = (found: number) => {
      const start = page.at[found];
      if (index === 0 && (splitsWord(text, start) || isNegative(text, start) !== isNegative(piece, at[0]))) return false;
      if (isLast && splitsWord(text, page.at[found + folded.length - 1] + 1)) return false;
      for (let i = 0; i < folded.length - 1; i++) {
        if (gapAfter(piece, { folded, at }, i) !== gapAfter(text, page, found + i)) return false;
      }
      return true;
    };
    let found = page.folded.indexOf(folded, from);
    while (found !== -1 && !saysTheSame(found)) found = page.folded.indexOf(folded, found + 1);
    if (found === -1) return null;
    if (first === -1) first = found;
    from = found + folded.length;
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

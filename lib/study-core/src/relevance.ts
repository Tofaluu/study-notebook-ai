interface PagedSource {
  id: string;
  name: string;
  pages: { pageNumber: number; text: string }[];
}

/** The most lecture text sent with one question. */
export const MAX_SOURCE_CHARS = 180_000;

// Enough for "give me an example" to stay on topic, too little to drown out a new one
const EARLIER_WEIGHT = 0.3;

const COMMON = new Set(
  "a an and are as at be but by can do does for from has have how i if in into is it its me my not of on or so that the their then there these this to was we what when where which why will with you your explain about mean means".split(" "),
);

/** Lower-case words with simple endings removed, so "rounding errors" finds "rounding error". */
function words(text: string): string[] {
  return (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => !COMMON.has(word))
    .map((word) => (word.length > 4 ? word.replace(/(?<!s)s$/, "") : word));
}

export const pageHeader = (source: PagedSource, pageNumber: number) =>
  `\n[SOURCE ${source.id} | ${source.name} | PAGE ${pageNumber}]\n`;

export const sourceLength = (sources: PagedSource[]) =>
  sources.reduce((sum, source) => sum + source.pages.reduce((n, page) => n + pageHeader(source, page.pageNumber).length + page.text.length, 0), 0);

/**
 * Picks the pages to send when lectures are too long to send whole. Pages are ranked against the question with BM25:
 * a rare word counts for more than a common one, and long pages get no head start. A strong page brings its neighbours
 * along, since an explanation often runs over the page break. The result keeps lecture order.
 */
export function selectPages<S extends PagedSource>(sources: S[], query: string, maxChars = MAX_SOURCE_CHARS, earlier = ""): S[] {
  if (sourceLength(sources) <= maxChars) return sources;

  const pages = sources.flatMap((source, s) =>
    source.pages.map((page, p) => ({ s, p, size: pageHeader(source, page.pageNumber).length + page.text.length, words: words(page.text), score: 0 })),
  );
  const average = pages.reduce((sum, page) => sum + page.words.length, 0) / pages.length || 1;
  const counts = pages.map((page) => {
    const count = new Map<string, number>();
    for (const word of page.words) count.set(word, (count.get(word) ?? 0) + 1);
    return count;
  });
  const asked = new Set(words(query));
  for (const word of new Set([...asked, ...words(earlier)])) {
    const found = counts.filter((count) => count.has(word)).length;
    if (found === 0) continue;
    const rarity = Math.log(1 + (pages.length - found + 0.5) / (found + 0.5));
    pages.forEach((page, i) => {
      const n = counts[i].get(word) ?? 0;
      page.score += ((asked.has(word) ? 1 : EARLIER_WEIGHT) * rarity * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * page.words.length) / average));
    });
  }

  const own = pages.map((page) => page.score);
  pages.forEach((page, i) => {
    const near = [i - 1, i + 1].filter((j) => pages[j]?.s === page.s).map((j) => own[j]);
    page.score = own[i] + 0.3 * Math.max(0, ...near);
  });

  // With no match at all, scores tie and this takes pages from the start
  const kept = new Set<string>();
  let room = maxChars;
  for (const page of [...pages].sort((a, b) => b.score - a.score)) {
    if (page.size > room) continue;
    kept.add(`${page.s}:${page.p}`);
    room -= page.size;
  }
  return sources
    .map((source, s) => ({ ...source, pages: source.pages.filter((_, p) => kept.has(`${s}:${p}`)) }))
    .filter((source) => source.pages.length > 0);
}

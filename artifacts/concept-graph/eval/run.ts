/**
 * Measures the two parts of grounding that need no AI, on a real textbook: does the page that answers a question reach
 * the model, and does the citation check tell real quotes from altered ones? Run with `pnpm run eval`.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { groundCitations, MAX_SOURCE_CHARS, selectPages, sourceLength } from "@workspace/study-core";
import set from "./questions.json";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

async function loadBook(): Promise<Uint8Array> {
  const cached = here(".cache/book.pdf");
  try {
    return new Uint8Array(await readFile(cached));
  } catch {
    const response = await fetch(set.url);
    if (!response.ok) throw new Error(`Could not download the book: ${response.status}`);
    const data = new Uint8Array(await response.arrayBuffer());
    await mkdir(here(".cache"), { recursive: true });
    await writeFile(cached, data);
    return data;
  }
}

const pdf = await getDocument({ data: await loadBook(), verbosity: 0 }).promise;
const pages: Array<{ pageNumber: number; text: string }> = [];
for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
  const { items } = await (await pdf.getPage(pageNumber)).getTextContent();
  const text = items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "")).join("").trim();
  pages.push({ pageNumber, text });
}
const book = { id: "book", name: "Think Python.pdf", pages };
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

console.log(`${set.book}: ${pages.length} pages, ${sourceLength([book]).toLocaleString("en-US")} characters\n`);

// 1. Page selection. Found = every page of the section that answers the question was sent
const fromTheStart = (limit: number) => {
  let room = limit;
  return new Set(pages.filter((page) => (room -= sourceLength([{ ...book, pages: [page] }])) >= 0).map((page) => page.pageNumber));
};
const ranked = (question: string, limit: number, earlier = "") =>
  new Set(selectPages([book], question, limit, earlier).flatMap((source) => source.pages.map((page) => page.pageNumber)));

console.log(`Page selection, ${set.questions.length} questions`);
for (const limit of [MAX_SOURCE_CHARS, 60_000, 20_000]) {
  const start = fromTheStart(limit);
  const missed: string[] = [];
  let startHits = 0;
  for (const { section, pages: [first, last], ask } of set.questions) {
    const wanted = Array.from({ length: last - first + 1 }, (_, i) => first + i + set.firstBookPage - 1);
    if (wanted.every((page) => start.has(page))) startHits++;
    const sent = ranked(ask, limit);
    if (!wanted.every((page) => sent.has(page))) missed.push(section);
  }
  const total = set.questions.length;
  console.log(
    `  ${limit.toLocaleString("en-US").padStart(7)} characters (${percent(limit, sourceLength([book]))} of the book): ` +
      `first pages only ${percent(startHits, total)}, ranked ${percent(total - missed.length, total)}` +
      (missed.length > 0 ? `  missed ${missed.join(", ")}` : ""),
  );
}

// 2. The same questions in the middle of a chat, at the app's limit
const pagesFor = ([first, last]: number[]) => Array.from({ length: last - first + 1 }, (_, i) => first + i + set.firstBookPage - 1);
const total = set.questions.length;
const found = (sentFor: (i: number) => Set<number>, wantedFor: (i: number) => number[]) =>
  percent(set.questions.filter((_, i) => { const sent = sentFor(i); return wantedFor(i).every((page) => sent.has(page)); }).length, total);

for (const limit of [MAX_SOURCE_CHARS, 60_000]) {
  // The turn before is about a section a third of the book away, and its answer is as long as a page
  const before = (i: number) => set.questions[(i + 13) % total];
  const answerTo = (i: number) => pages[pagesFor(before(i).pages)[0] - 1].text;
  const own = (i: number) => pagesFor(set.questions[i].pages);
  console.log(`\nIn a chat, ${limit.toLocaleString("en-US")} characters`);
  console.log(`  new topic, whole chat used as the query    ${found((i) => ranked(`${before(i).ask} ${answerTo(i)} ${set.questions[i].ask}`, limit), own)}`);
  console.log(`  new topic, earlier questions weighed less  ${found((i) => ranked(set.questions[i].ask, limit, before(i).ask), own)}`);
  console.log(`  "Can you give me an example?" on its own   ${found(() => ranked("Can you give me an example?", limit), own)}`);
  console.log(`  "Can you give me an example?" in the chat  ${found((i) => ranked("Can you give me an example?", limit, set.questions[i].ask), own)}`);
}

// 3. Citation check, on every tenth sentence in the book
const sentences = pages.flatMap(({ pageNumber, text }) =>
  (text.replace(/\s+/g, " ").match(/[A-Z][^.!?]{50,220}[.!?](?= |$)/g) ?? []).map((quote) => ({ pageNumber, quote })),
);
const sample = sentences.filter((_, i) => i % 10 === 0);
const check = (excerpt: string, pageNumber: number) => groundCitations([{ sourceId: "book", sourceName: book.name, pageNumber, excerpt }], [book])[0];

/** Swaps one word in the middle for the word at the same place in another sentence. */
const altered = sample.flatMap(({ pageNumber, quote }, i) => {
  const words = quote.split(" ");
  const at = Math.floor(words.length / 2);
  const donor = sample[(i + 1) % sample.length].quote.split(" ");
  const word = donor[Math.floor(donor.length / 2)];
  if (word.toLowerCase().replace(/\W/g, "") === words[at].toLowerCase().replace(/\W/g, "")) return [];
  return [{ pageNumber, quote: words.with(at, word).join(" ") }];
});

const real = sample.filter(({ quote, pageNumber }) => check(quote, pageNumber)?.verified);
const moved = sample.filter(({ quote, pageNumber }) => {
  const result = check(quote, pageNumber === 30 ? 31 : 30);
  return result?.verified && result.pageNumber === pageNumber;
});
const caught = altered.filter(({ quote, pageNumber }) => !check(quote, pageNumber)?.verified);

console.log(`\nCitation check, ${sample.length} sentences`);
console.log(`  real quotes accepted            ${percent(real.length, sample.length)} (${real.length}/${sample.length})`);
console.log(`  wrong page number corrected     ${percent(moved.length, sample.length)} (${moved.length}/${sample.length})`);
console.log(`  quotes with one word changed, flagged  ${percent(caught.length, altered.length)} (${caught.length}/${altered.length})`);

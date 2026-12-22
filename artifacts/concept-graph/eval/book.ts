import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import set from "./questions.json";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

async function download(): Promise<Uint8Array> {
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

const pdf = await getDocument({ data: await download(), verbosity: 0 }).promise;
const pages: Array<{ pageNumber: number; text: string }> = [];
for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
  const { items } = await (await pdf.getPage(pageNumber)).getTextContent();
  const text = items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "")).join("").trim();
  pages.push({ pageNumber, text });
}
export const book = { id: "book", name: "Think Python.pdf", pages };

/** Page numbers in the PDF for the printed pages a section covers. */
export const pagesFor = ([first, last]: number[]) => Array.from({ length: last - first + 1 }, (_, i) => first + i + set.firstBookPage - 1);

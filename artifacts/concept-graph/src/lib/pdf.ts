// Safari < 16 lacks async iteration on ReadableStream, which causes pdf.js to crash 
// with "undefined is not a function" during getTextContent. This polyfill fixes it.
type AsyncIterableStream = ReadableStream & { [Symbol.asyncIterator]?: () => AsyncGenerator<unknown> };

if (typeof ReadableStream !== 'undefined' && !(ReadableStream.prototype as AsyncIterableStream)[Symbol.asyncIterator]) {
  (ReadableStream.prototype as AsyncIterableStream)[Symbol.asyncIterator] = async function* (this: ReadableStream) {
    const reader = this.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        yield value;
      }
    } finally {
      reader.releaseLock();
    }
  };
}

// Safari < 17.4 lacks Promise.withResolvers, which pdf.js v4 heavily relies on.
if (typeof Promise.withResolvers === 'undefined') {
  Promise.withResolvers = function <T>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: any) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}

import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { locateQuote } from '@workspace/study-core';
import PdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs?worker';

// Use Vite's worker to avoid CDN 404s and Safari cross-origin blocks
pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker();

export interface LecturePage {
  pageNumber: number;
  text: string;
}

type PdfPage = pdfjsLib.PDFPageProxy;
type TextItem = Extract<Awaited<ReturnType<PdfPage['getTextContent']>>['items'][number], { str: string }>;

/** A page's text, and which run of it each piece on the page became. Line breaks are kept so it stays readable. */
async function readPage(page: PdfPage): Promise<{ text: string; runs: Array<{ start: number; item: TextItem }> }> {
  const { items } = await page.getTextContent();
  let text = '';
  const runs = [];
  for (const item of items) {
    if (!('str' in item)) continue;
    runs.push({ start: text.length, item });
    text += item.str + (item.hasEOL ? '\n' : ' ');
  }
  return { text, runs };
}

export const openPdf = (data: ArrayBuffer) => pdfjsLib.getDocument({ data }).promise;

export async function extractTextFromPDF(file: File): Promise<{ text: string, pages: LecturePage[], pageCount: number }> {
  const pdf = await openPdf(await file.arrayBuffer());
  const pages: LecturePage[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const { text } = await readPage(await pdf.getPage(i));
    pages.push({ pageNumber: i, text: text.trim() });
  }
  return { text: pages.map((page) => page.text).join('\n\n'), pages, pageCount: pdf.numPages };
}

/** Part of a page, as percentages of its width and height. */
export interface PageArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Draws a page to fit `width` and returns where a quote sits on it, one area per piece of text. */
export async function drawPage(page: PdfPage, canvas: HTMLCanvasElement, width: number, quote: string): Promise<PageArea[]> {
  const natural = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: (width * Math.min(2, window.devicePixelRatio || 1)) / natural.width });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;

  const { text, runs } = await readPage(page);
  const found = locateQuote(text, quote);
  if (!found) return [];
  return runs.flatMap(({ start, item }) => {
    const length = item.str.length;
    const from = Math.max(0, found.start - start);
    const to = Math.min(length, found.end - start);
    if (from >= to || !item.str.slice(from, to).trim()) return [];
    // Letters vary in width, so a run cut partway is measured by its share of the letters. Close enough to mark a line
    const [x, y] = [item.transform[4], item.transform[5]];
    const corners = [
      viewport.convertToViewportPoint(x + (item.width * from) / length, y - item.height * 0.25),
      viewport.convertToViewportPoint(x + (item.width * to) / length, y + item.height * 0.9),
    ];
    const [left, right] = corners.map((corner) => corner[0]).sort((a, b) => a - b);
    const [top, bottom] = corners.map((corner) => corner[1]).sort((a, b) => a - b);
    return [{
      left: (left / viewport.width) * 100,
      top: (top / viewport.height) * 100,
      width: ((right - left) / viewport.width) * 100,
      height: ((bottom - top) / viewport.height) * 100,
    }];
  });
}

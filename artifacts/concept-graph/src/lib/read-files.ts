import type { LectureSource } from '@workspace/api-client-react';
import { keepPdf } from './pdf-files';

export const ACCEPTED_FILES = 'application/pdf,.pdf,image/png,image/jpeg,image/webp';

const isPdf = (file: File) => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
const isImage = (file: File) => file.type.startsWith('image/');

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// A question may carry 8 MB in all, and models shrink anything larger than this anyway
const MAX_IMAGE_SIDE = 2000;
const LARGE_IMAGE_BYTES = 1_000_000;

/** Phone photos are several megabytes each; a smaller copy reads just as well. */
async function shrink(file: File): Promise<File> {
  if (file.size <= LARGE_IMAGE_BYTES) return file;
  const image = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  return blob && blob.size < file.size ? new File([blob], file.name, { type: 'image/jpeg' }) : file;
}

export async function readImage(file: File, name = file.name): Promise<LectureSource> {
  const text = `[Image file: ${name}]`;
  const image = await shrink(file);
  return {
    id: crypto.randomUUID(),
    name,
    type: 'image',
    text,
    base64Data: await readAsDataUrl(image),
    mimeType: image.type,
    pageCount: 1,
    pages: [{ pageNumber: 1, text }],
  };
}

/** Returns nothing when the PDF has no text, only pictures of pages. */
async function readPdf(file: File): Promise<LectureSource | null> {
  const { extractTextFromPDF } = await import('./pdf');
  const { text, pageCount, pages } = await extractTextFromPDF(file);
  if (!text.trim()) return null;
  const id = crypto.randomUUID();
  await keepPdf(id, file);
  return { id, name: file.name, type: 'pdf', text, pageCount, pages };
}

/** Turns chosen files into materials. One bad file doesn't cost the others; `problem` says what was left out. */
export async function readFiles(files: File[]): Promise<{ sources: LectureSource[]; problem: string | null }> {
  const sources: LectureSource[] = [];
  const problems: string[] = [];
  const usable = files.filter((file) => isPdf(file) || isImage(file));
  if (usable.length === 0) return { sources, problem: 'Please choose PDF or image files.' };

  const skipped = files.length - usable.length;
  if (skipped > 0) problems.push(`${skipped} unsupported ${skipped === 1 ? 'file' : 'files'} skipped.`);
  for (const file of usable) {
    try {
      const source = isPdf(file) ? await readPdf(file) : await readImage(file);
      if (source) sources.push(source);
      else problems.push(`${file.name} has no text to read, only pictures of pages. Add screenshots of the pages you need instead.`);
    } catch (error) {
      console.error('Could not read file:', error);
      problems.push(`${file.name} could not be read.`);
    }
  }
  return { sources, problem: problems.join(' ') || null };
}

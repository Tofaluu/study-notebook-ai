import { del, get, keys, set } from 'idb-keyval';
import type { LectureSource } from '@workspace/api-client-react';
import { DEMO_SOURCE_ID } from './demo';

// The PDFs themselves stay on this device: only their text is synced. Anywhere else, a citation opens the text.
const PREFIX = 'lecture-pdf:';

export async function keepPdf(sourceId: string, file: File): Promise<void> {
  try {
    await set(PREFIX + sourceId, await file.arrayBuffer());
  } catch (error) {
    // Out of space, most likely. The lecture still works from its text
    console.warn('Could not keep the PDF:', error);
  }
}

export async function loadPdf(source: LectureSource): Promise<ArrayBuffer | undefined> {
  if (source.id !== DEMO_SOURCE_ID) return get<ArrayBuffer>(PREFIX + source.id);
  const response = await fetch(`${import.meta.env.BASE_URL}demo-lecture.pdf`);
  return response.ok ? response.arrayBuffer() : undefined;
}

/** Deletes every kept PDF that no notebook uses any more. */
export async function dropUnusedPdfs(sources: LectureSource[]): Promise<void> {
  const used = new Set(sources.map((source) => PREFIX + source.id));
  for (const key of await keys()) {
    if (typeof key === 'string' && key.startsWith(PREFIX) && !used.has(key)) await del(key);
  }
}

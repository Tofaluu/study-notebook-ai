import type { Chat } from './db';
import type { NotebookChanges } from './shared-notebooks';

export interface CloudStore {
  upsert(chats: Chat[]): Promise<void>;
  remove(ids: string[]): Promise<void>;
}

export type SyncStatus = 'saved' | 'failed';

/**
 * Sends changed notebooks to the cloud one save at a time. A notebook only counts as saved once the store accepts it,
 * so a failed save is sent again, with whatever has changed since.
 */
export function createCloudSync(store: CloudStore, onStatus: (status: SyncStatus) => void, retryMs = 5000) {
  const saved = new Map<string, Chat>();
  let latest: Chat[] | null = null;
  let running: Promise<void> | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;

  // Notebooks are never changed in place, so a different object means a different notebook
  const pending = (chats: Chat[]) => {
    const kept = new Set(chats.map((chat) => chat.id));
    return {
      changed: chats.filter((chat) => saved.get(chat.id) !== chat),
      removed: [...saved.keys()].filter((id) => !kept.has(id)),
    };
  };

  const run = async () => {
    try {
      while (latest) {
        const { changed, removed } = pending(latest);
        if (changed.length === 0 && removed.length === 0) break;
        if (removed.length > 0) {
          await store.remove(removed);
          removed.forEach((id) => saved.delete(id));
        }
        if (changed.length > 0) {
          await store.upsert(changed);
          changed.forEach((chat) => saved.set(chat.id, chat));
        }
      }
      onStatus('saved');
    } catch (error) {
      console.error('Could not save to the cloud:', error);
      onStatus('failed');
      retry = setTimeout(flush, retryMs);
    }
  };

  const flush = (): Promise<void> => {
    clearTimeout(retry);
    running ??= run().finally(() => { running = null; });
    return running;
  };

  return {
    /** Notebooks just read from the cloud. */
    loaded: (chats: Chat[]) => chats.forEach((chat) => saved.set(chat.id, chat)),
    /** Another tab has these; `chats` is everything as it now stands. */
    savedElsewhere: ({ changed, removed }: NotebookChanges, chats: Chat[]) => {
      changed.forEach((chat) => saved.set(chat.id, chat));
      removed.forEach((id) => saved.delete(id));
      if (latest) latest = chats;
    },
    save: (chats: Chat[]) => {
      latest = chats;
      return flush();
    },
    flush,
  };
}

/** Guest notebooks to bring into an account: not the demo or an empty one that was never touched. */
export const worthKeeping = (chats: Chat[]) => chats.filter((chat) => chat.updatedAt !== chat.createdAt);

import type { AppState, Chat } from './db';

export interface NotebookChanges {
  changed: Chat[];
  removed: string[];
}

/** Knows what this browser tab last saved or was told, so it saves only what it changed itself. */
export function createChangeTracker() {
  const known = new Map<string, Chat | null>();
  return {
    reset(chats: Chat[]) {
      known.clear();
      chats.forEach((chat) => known.set(chat.id, chat));
    },
    // Notebooks are never changed in place, so a different object means a different notebook
    take(chats: Chat[]): NotebookChanges {
      const kept = new Set(chats.map((chat) => chat.id));
      const changed = chats.filter((chat) => known.get(chat.id) !== chat);
      const removed = [...known.keys()].filter((id) => !kept.has(id));
      changed.forEach((chat) => known.set(chat.id, chat));
      removed.forEach((id) => known.delete(id));
      return { changed, removed };
    },
    /** The save failed, so these go out again with the next one. */
    putBack({ changed, removed }: NotebookChanges) {
      changed.forEach((chat) => known.delete(chat.id));
      removed.forEach((id) => known.set(id, null));
    },
  };
}

/** New notebooks go first, changed ones stay where they are. */
export function applyChanges(chats: Chat[], { changed, removed }: NotebookChanges): Chat[] {
  const updates = new Map(changed.map((chat) => [chat.id, chat]));
  const gone = new Set(removed);
  const existing = new Set(chats.map((chat) => chat.id));
  return [
    ...changed.filter((chat) => !existing.has(chat.id)),
    ...chats.filter((chat) => !gone.has(chat.id)).map((chat) => updates.get(chat.id) ?? chat),
  ];
}

/** Takes in what another tab saved, without moving this one to a different page. */
export function takeIn(state: AppState, { changed, removed }: NotebookChanges): AppState {
  const mine = new Map(state.chats.map((chat) => [chat.id, chat]));
  const newer = changed.flatMap((chat) => {
    const own = mine.get(chat.id);
    if (!own) return [chat];
    if (own.updatedAt > chat.updatedAt) return [];
    return [chat.tabs.some((tab) => tab.id === own.activeTabId) ? { ...chat, activeTabId: own.activeTabId } : chat];
  });
  const chats = applyChanges(state.chats, { changed: newer, removed });
  const isOpen = chats.some((chat) => chat.id === state.activeChatId);
  return { ...state, chats, activeChatId: isOpen ? state.activeChatId : chats[0]?.id ?? null };
}

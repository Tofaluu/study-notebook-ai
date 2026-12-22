import { get, set, update } from 'idb-keyval';
import type { LectureSource, StudyExplanation, TechnicalConceptExplanation, SelectedPassageExplanation, StudyModel, QuizQuestion } from '@workspace/api-client-react';

export interface HistoryItem {
  id: string;
  type: 'user' | 'ai' | 'note';
  content: string;
  explanation?: StudyExplanation;
  noteTitle?: string;
  pinned?: boolean;
  hiddenInReader?: boolean;
  originalTitle?: string;
  originalAnswerMarkdown?: string;
  editedAt?: number;
  timestamp: number;
}

export type TabType = 'chat' | 'concept' | 'follow-up';

export interface BaseTab {
  id: string;
  type: TabType;
  title: string;
  customName?: string;
  customWidth?: number;
  parentId?: string;
}

export interface ChatTab extends BaseTab {
  type: 'chat';
}

export interface ConceptTab extends BaseTab {
  type: 'concept';
  term: string;
  contextSnippet: string;
  model?: StudyModel;
  explanation?: TechnicalConceptExplanation;
  /** One pick per question; null until it is answered */
  quiz?: { questions: QuizQuestion[]; picks: Array<number | null> };
}

export interface FollowUpTab extends BaseTab {
  type: 'follow-up';
  selectedText: string;
  question: string;
  answerContext: string;
  model?: StudyModel;
  explanation?: SelectedPassageExplanation;
}

export type WorkspaceTab = ChatTab | ConceptTab | FollowUpTab;

export type NotebookAccentDot = 'teal' | 'sage' | 'amber' | 'rose' | 'slate';

export interface Chat {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  history: HistoryItem[];
  sources: LectureSource[];
  tabs: WorkspaceTab[];
  /** Concept pages whose tab was closed. Their answers and check results are kept for the map and for opening again */
  closedConcepts?: ConceptTab[];
  activeTabId: string;
  folder?: string;
  accentDot?: NotebookAccentDot;
}

export interface AppState {
  chats: Chat[];
  activeChatId: string | null;
  loadFailed?: boolean;
}

const CHATS_KEY = 'study-notebook-chats-v2';
const ACTIVE_CHAT_KEY = 'study-notebook-active-chat-v2';
const OLD_HISTORY_KEY = 'study-notebook-history-v1';
const OLD_SOURCES_KEY = 'study-notebook-sources-v1';
let saveQueue: Promise<void> = Promise.resolve();

export function createEmptyChat(): Chat {
  const id = crypto.randomUUID();
  const tabId = crypto.randomUUID();
  return {
    id,
    title: 'New Session',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    history: [],
    sources: [],
    tabs: [{ id: tabId, type: 'chat', title: 'Chat' }],
    activeTabId: tabId
  };
}

import { supabase } from './supabase';
import { del } from 'idb-keyval';
import { createDemoChat } from './demo';
import { dropUnusedPdfs } from './pdf-files';
import { applyChanges, createChangeTracker, takeIn, type NotebookChanges } from './shared-notebooks';
import { createCloudSync, worthKeeping, type SyncStatus } from './sync';

const toRow = (chat: Chat, userId: string) => ({
  id: chat.id,
  user_id: userId,
  data: chat,
  updated_at: new Date(chat.updatedAt).toISOString(),
});

export const SYNC_STATUS_EVENT = 'notebook-sync-status';

const cloud = createCloudSync(
  {
    async upsert(chats) {
      const user = await getSignedInUser();
      if (!user) throw new Error('Signed out');
      const { error } = await supabase.from('chats').upsert(chats.map((chat) => toRow(chat, user.id)));
      if (error) throw error;
    },
    async remove(ids) {
      const { error } = await supabase.from('chats').delete().in('id', ids);
      if (error) throw error;
    },
  },
  (status) => window.dispatchEvent(new CustomEvent<SyncStatus>(SYNC_STATUS_EVENT, { detail: status })),
);

const tracker = createChangeTracker();
let latest: Chat[] = [];

interface TabMessage extends NotebookChanges {
  userId: string | null;
}
const otherTabs = new BroadcastChannel('notebooks');

/** Calls back with an update to apply whenever another tab saves something. */
export function onOtherTabSaved(apply: (update: (state: AppState) => AppState) => void) {
  const listen = async ({ data }: MessageEvent<TabMessage>) => {
    if (data.userId !== ((await getSignedInUser())?.id ?? null)) return;
    apply((state) => {
      const next = takeIn(state, data);
      const taken = tracker.take(next.chats);
      latest = next.chats;
      if (data.userId) cloud.savedElsewhere(taken, latest);
      return next;
    });
  };
  otherTabs.addEventListener('message', listen);
  return () => otherTabs.removeEventListener('message', listen);
}

/** Sends anything still unsaved now instead of at the next retry. */
export const saveNow = () => cloud.flush();

export async function clearLocalChats() {
  await del(CHATS_KEY);
  await del(ACTIVE_CHAT_KEY);
}

/** Moves guest notebooks into the account. They stay on this device unless the cloud has accepted them. */
export async function migrateLocalToCloud(userId: string) {
  const chats = worthKeeping((await get<Chat[]>(CHATS_KEY)) ?? []);
  if (chats.length > 0) {
    const { error } = await supabase.from('chats').upsert(chats.map((chat) => toRow(chat, userId)));
    if (error) throw error;
  }
  await clearLocalChats();
}

// Reads the cached session from local storage instead of making a network
// round-trip on every load and save; Supabase RLS still authorizes each query.
async function getSignedInUser() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user ?? null;
}

export async function loadAppState(): Promise<AppState> {
  const state = await readAppState();
  tracker.reset(state.chats);
  latest = state.chats;
  if (!state.loadFailed) void dropUnusedPdfs(state.chats.flatMap((chat) => chat.sources)).catch(console.error);
  return state;
}

async function readAppState(): Promise<AppState> {
  try {
    let activeChatId = await get<string | null>(ACTIVE_CHAT_KEY);

    const user = await getSignedInUser();

    // GUEST MODE
    if (!user) {
      let chats = await get<Chat[]>(CHATS_KEY);
      if (!chats || chats.length === 0) {
        // First visit: open the pre-generated demo so the app is explorable without an API key
        const initialChat = createDemoChat();
        chats = [initialChat];
        activeChatId = initialChat.id;
        await setAppState({ chats, activeChatId });
      }
      return { chats, activeChatId: activeChatId || chats[0].id };
    }

    // CLOUD MODE
    const { data: dbChats, error } = await supabase
      .from('chats')
      .select('*')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false });

    if (error) throw error;

    let chats: Chat[] = [];
    if (dbChats && dbChats.length > 0) {
      chats = dbChats.map(row => row.data as Chat);
      cloud.loaded(chats);

      if (!activeChatId || !chats.find(c => c.id === activeChatId)) {
        activeChatId = chats[0].id;
      }
    } else {
      const initialChat = createEmptyChat();
      chats = [initialChat];
      activeChatId = initialChat.id;
      await setAppState({ chats, activeChatId });
    }
    
    return { chats, activeChatId: activeChatId || chats[0]?.id || null };
  } catch (e) {
    console.error('Failed to load from DB:', e);
    return { chats: [], activeChatId: null, loadFailed: true };
  }
}

export async function setAppState(state: AppState) {
  // Worked out now, not when its turn comes: by then another tab's notebooks may have been taken in
  const changes = tracker.take(state.chats);
  latest = state.chats;
  saveQueue = saveQueue
    .catch(() => undefined)
    .then(async () => {
      // The notebooks go first: a reload right after an edit cuts off whatever is still waiting
      const savesActive = () => set(ACTIVE_CHAT_KEY, state.activeChatId);
      if (changes.changed.length === 0 && changes.removed.length === 0) return savesActive();

      const user = await getSignedInUser();
      if (user) void cloud.save(latest);
      else await update<Chat[]>(CHATS_KEY, (stored) => applyChanges(stored ?? [], changes));
      await savesActive();
      otherTabs.postMessage({ ...changes, userId: user?.id ?? null } satisfies TabMessage);
    })
    .catch((error) => {
      tracker.putBack(changes);
      throw error;
    });
  return saveQueue;
}

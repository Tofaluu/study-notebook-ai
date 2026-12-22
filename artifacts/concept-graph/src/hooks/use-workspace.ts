import { useState, useEffect, useCallback } from 'react';
import { loadAppState, onOtherTabSaved, setAppState, createEmptyChat, AppState, Chat, WorkspaceTab, ConceptTab, HistoryItem, type NotebookAccentDot } from '@/lib/db';
import { LectureSource } from '@workspace/api-client-react';
import { createDemoChat } from '@/lib/demo';

export function useWorkspace() {
  const [state, setState] = useState<AppState | null>(null);

  useEffect(() => {
    loadAppState().then(setState);
    return onOtherTabSaved((update) => setState((prev) => prev && update(prev)));
  }, []);

  const updateState = useCallback((updater: (prev: AppState) => AppState) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      setAppState(next).catch(console.error);
      return next;
    });
  }, []);

  const createChat = useCallback(() => {
    updateState(prev => {
      const newChat = createEmptyChat();
      return {
        chats: [newChat, ...prev.chats],
        activeChatId: newChat.id
      };
    });
  }, [updateState]);

  const openDemo = useCallback(() => {
    updateState(prev => {
      const demoChat = createDemoChat();
      return {
        chats: [demoChat, ...prev.chats],
        activeChatId: demoChat.id
      };
    });
  }, [updateState]);

  const switchChat = useCallback((id: string) => {
    updateState(prev => ({ ...prev, activeChatId: id }));
  }, [updateState]);

  const deleteChat = useCallback((id: string) => {
    updateState(prev => {
      const remaining = prev.chats.filter(c => c.id !== id);
      if (remaining.length === 0) {
        const newChat = createEmptyChat();
        return { chats: [newChat], activeChatId: newChat.id };
      }
      return {
        chats: remaining,
        activeChatId: prev.activeChatId === id ? remaining[0].id : prev.activeChatId
      };
    });
  }, [updateState]);

  const deleteChats = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    updateState(prev => {
      const remaining = prev.chats.filter(c => !idSet.has(c.id));
      if (remaining.length === 0) {
        const newChat = createEmptyChat();
        return { chats: [newChat], activeChatId: newChat.id };
      }
      return {
        chats: remaining,
        activeChatId: prev.activeChatId && idSet.has(prev.activeChatId) ? remaining[0].id : prev.activeChatId
      };
    });
  }, [updateState]);

  const deleteAllChats = useCallback(() => {
    updateState(() => {
      const newChat = createEmptyChat();
      return { chats: [newChat], activeChatId: newChat.id };
    });
  }, [updateState]);

  const renameChat = useCallback((id: string, title: string) => {
    updateState(prev => ({
      ...prev,
      chats: prev.chats.map(c => c.id === id ? { ...c, title, updatedAt: Date.now() } : c)
    }));
  }, [updateState]);

  const updateChatMeta = useCallback(
    (id: string, updates: { folder?: string | null; accentDot?: NotebookAccentDot | null }) => {
      updateState(prev => ({
        ...prev,
        chats: prev.chats.map(c => {
          if (c.id !== id) return c;
          const next: Chat = { ...c, updatedAt: Date.now() };
          if ('folder' in updates) {
            const trimmed = updates.folder?.trim();
            if (trimmed) next.folder = trimmed.slice(0, 40);
            else delete next.folder;
          }
          if ('accentDot' in updates) {
            if (updates.accentDot) next.accentDot = updates.accentDot;
            else delete next.accentDot;
          }
          return next;
        }),
      }));
    },
    [updateState],
  );

  const activeChat = state?.chats.find(c => c.id === state.activeChatId) || state?.chats[0] || null;

  const updateChat = useCallback((chatId: string, updater: (chat: Chat) => Chat) => {
    updateState(prev => {
      return {
        ...prev,
        chats: prev.chats.map(c => c.id === chatId ? updater(c) : c)
      };
    });
  }, [updateState]);

  const addTab = useCallback((chatId: string, tab: WorkspaceTab) => {
    updateChat(chatId, chat => {
      let newTabs = [...chat.tabs];
      let insertIndex = newTabs.length;
      if (tab.parentId) {
        const parentIndex = newTabs.findIndex(t => t.id === tab.parentId);
        if (parentIndex !== -1) {
          let i = parentIndex + 1;
          while (i < newTabs.length && newTabs[i].parentId === tab.parentId) {
            i++;
          }
          insertIndex = i;
        }
      }
      newTabs.splice(insertIndex, 0, tab);
      return {
        ...chat,
        tabs: newTabs,
        closedConcepts: chat.closedConcepts?.filter(t => t.id !== tab.id),
        activeTabId: tab.id,
        updatedAt: Date.now()
      };
    });
  }, [updateChat]);

  const closeTab = useCallback((chatId: string, tabId: string) => {
    updateChat(chatId, chat => {
      const tabsToRemove = new Set([tabId]);
      chat.tabs.forEach(t => {
        if (t.parentId === tabId) tabsToRemove.add(t.id);
      });

      const closed = chat.tabs.filter((t): t is ConceptTab => t.type === 'concept' && !!t.explanation && tabsToRemove.has(t.id));
      const tabs = chat.tabs.filter(t => !tabsToRemove.has(t.id));
      const activeTabId = tabsToRemove.has(chat.activeTabId)
        ? tabs[tabs.length - 1].id 
        : chat.activeTabId;
        
      return {
        ...chat,
        tabs,
        closedConcepts: [...(chat.closedConcepts ?? []), ...closed],
        activeTabId,
        updatedAt: Date.now()
      };
    });
  }, [updateChat]);

  const switchTab = useCallback((chatId: string, tabId: string) => {
    updateChat(chatId, chat => ({ ...chat, activeTabId: tabId, updatedAt: Date.now() }));
  }, [updateChat]);

  const reorderTabs = useCallback((chatId: string, tabs: WorkspaceTab[]) => {
    updateChat(chatId, chat => ({ ...chat, tabs, updatedAt: Date.now() }));
  }, [updateChat]);

  const updateTab = useCallback((chatId: string, tabId: string, updates: Partial<WorkspaceTab>) => {
    updateChat(chatId, chat => ({
      ...chat,
      tabs: chat.tabs.map(t => t.id === tabId ? { ...t, ...updates } as WorkspaceTab : t),
      updatedAt: Date.now()
    }));
  }, [updateChat]);

  const setSources = useCallback((chatId: string, sources: LectureSource[]) => {
    updateChat(chatId, chat => ({ ...chat, sources, updatedAt: Date.now() }));
  }, [updateChat]);

  const addHistory = useCallback((chatId: string, items: HistoryItem[]) => {
    updateChat(chatId, chat => ({ ...chat, history: [...chat.history, ...items], updatedAt: Date.now() }));
  }, [updateChat]);

  const removeHistoryItem = useCallback((chatId: string, itemId: string) => {
    updateChat(chatId, chat => ({
      ...chat,
      history: chat.history.filter(h => h.id !== itemId),
      updatedAt: Date.now()
    }));
  }, [updateChat]);

  const removeHistoryItems = useCallback((chatId: string, itemIds: string[]) => {
    if (itemIds.length === 0) return;
    const idSet = new Set(itemIds);
    updateChat(chatId, chat => ({
      ...chat,
      history: chat.history.filter(h => !idSet.has(h.id)),
      updatedAt: Date.now()
    }));
  }, [updateChat]);

  const updateHistoryItem = useCallback(
    (chatId: string, itemId: string, updater: (item: HistoryItem) => HistoryItem) => {
      updateChat(chatId, chat => ({
        ...chat,
        history: chat.history.map(h => (h.id === itemId ? updater(h) : h)),
        updatedAt: Date.now()
      }));
    },
    [updateChat],
  );

  return {
    state,
    activeChat,
    createChat,
    openDemo,
    switchChat,
    deleteChat,
    deleteChats,
    deleteAllChats,
    renameChat,
    updateChatMeta,
    addTab,
    closeTab,
    switchTab,
    updateTab,
    reorderTabs,
    setSources,
    addHistory,
    removeHistoryItem,
    removeHistoryItems,
    updateHistoryItem
  };
}





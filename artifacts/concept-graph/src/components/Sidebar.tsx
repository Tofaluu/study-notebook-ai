import { useSaveFailed } from '@/hooks/use-sync-status';
import React, { useState } from 'react';
import { Trash2, Plus, Edit2, Check, X, Search, Folder, ChevronRight, ChevronDown } from 'lucide-react';
import { AccountBar } from '@/components/AccountBar';
import { MaterialsPanel } from '@/components/MaterialsPanel';
import { SectionMenu } from '@/components/SectionMenu';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Chat, type NotebookAccentDot } from '@/lib/db';
import type { LectureSource } from '@workspace/api-client-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

// The notebook mark: a closed notebook with its ribbon bookmark in the accent (public/favicon.svg is the same drawing)
function NotebookMark() {
  return (
    <svg className="h-7 w-7 shrink-0 text-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4.5" y="2.5" width="15" height="19" rx="2.5" />
      <path d="M8.5 2.5v19" />
      <path d="M13.5 2.5v8l2-1.6 2 1.6v-8z" className="fill-primary stroke-primary" />
    </svg>
  );
}

const ACCENT_DOT_OPTIONS: { value: NotebookAccentDot; label: string; dotClass: string }[] = [
  { value: 'teal', label: 'Teal', dotClass: 'bg-teal-600 dark:bg-teal-400' },
  { value: 'sage', label: 'Sage', dotClass: 'bg-emerald-600 dark:bg-emerald-400' },
  { value: 'amber', label: 'Amber', dotClass: 'bg-amber-600 dark:bg-amber-400' },
  { value: 'rose', label: 'Rose', dotClass: 'bg-rose-600 dark:bg-rose-400' },
  { value: 'slate', label: 'Slate', dotClass: 'bg-slate-500 dark:bg-slate-400' },
];

const ACCENT_DOT_CLASS: Record<NotebookAccentDot, string> = {
  teal: 'bg-teal-600 dark:bg-teal-400',
  sage: 'bg-emerald-600 dark:bg-emerald-400',
  amber: 'bg-amber-600 dark:bg-amber-400',
  rose: 'bg-rose-600 dark:bg-rose-400',
  slate: 'bg-slate-500 dark:bg-slate-400',
};

interface SidebarProps {
  isOpen: boolean;
  chats: Chat[];
  activeChatId: string | null;
  activeChat: Chat | null;
  onCreateChat: () => void;
  onSwitchChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onDeleteChats: (ids: string[]) => void;
  onDeleteAllChats: () => void;
  onRenameChat: (id: string, newTitle: string) => void;
  onUpdateChatMeta: (id: string, updates: { folder?: string | null; accentDot?: NotebookAccentDot | null }) => void;
  onSetSources: (sources: LectureSource[]) => void;
}

export function Sidebar({ isOpen, chats, activeChatId, activeChat, onCreateChat, onSwitchChat, onDeleteChat, onDeleteChats, onDeleteAllChats, onRenameChat, onUpdateChatMeta, onSetSources }: SidebarProps) {
  const saveFailed = useSaveFailed();
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [isSelectingChats, setIsSelectingChats] = useState(false);
  const [selectedChatIds, setSelectedChatIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());
  const [organizingChatId, setOrganizingChatId] = useState<string | null>(null);
  const [folderDraft, setFolderDraft] = useState('');
  // Which bulk removal is waiting for confirmation (opened from a section's ⋯ menu or multi-select)
  const [confirming, setConfirming] = useState<'notebooks' | 'selected-notebooks' | null>(null);
  const notebooksMenuRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!isSelectingChats) return;
    const validIds = new Set(chats.map(c => c.id));
    setSelectedChatIds(prev => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
    if (chats.length <= 1) {
      setIsSelectingChats(false);
      setSelectedChatIds(new Set());
    }
  }, [chats, isSelectingChats]);

  React.useEffect(() => {
    if (!isSelectingChats || confirming) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSelectingChats(false);
        setSelectedChatIds(new Set());
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isSelectingChats, confirming]);

  const toggleChatSelection = (id: string) => {
    setSelectedChatIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelectionMode = () => {
    setIsSelectingChats(false);
    setSelectedChatIds(new Set());
  };

  const allChatsSelected = chats.length > 0 && selectedChatIds.size === chats.length;
  const selectedCount = selectedChatIds.size;

  React.useEffect(() => {
    if (!organizingChatId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-organize-popover]')) {
        setOrganizingChatId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOrganizingChatId(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [organizingChatId]);

  const existingFolders = React.useMemo(() => {
    const names = new Set<string>();
    for (const c of chats) {
      if (c.folder?.trim()) names.add(c.folder.trim());
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [chats]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleChats = React.useMemo(() => {
    if (!normalizedQuery) return chats;
    return chats.filter(
      (c) =>
        c.title.toLowerCase().includes(normalizedQuery) ||
        (c.folder?.toLowerCase().includes(normalizedQuery) ?? false),
    );
  }, [chats, normalizedQuery]);

  const { folderGroups, unfiledChats } = React.useMemo(() => {
    const map = new Map<string, Chat[]>();
    const unfiled: Chat[] = [];
    for (const c of visibleChats) {
      const folderName = c.folder?.trim();
      if (folderName) {
        const list = map.get(folderName) ?? [];
        list.push(c);
        map.set(folderName, list);
      } else {
        unfiled.push(c);
      }
    }
    const groups = Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, items]) => ({ name, items }));
    return { folderGroups: groups, unfiledChats: unfiled };
  }, [visibleChats]);

  const toggleFolderCollapsed = (folderName: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderName)) next.delete(folderName);
      else next.add(folderName);
      return next;
    });
  };

  return (
    <aside className={`
      bg-muted border-border flex flex-col shrink-0 transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]
      absolute md:relative z-50 h-[100dvh]
      ${isOpen
        ? "translate-x-0 w-72 lg:w-80 border-r opacity-100"
        : "-translate-x-full md:translate-x-0 md:w-0 border-r-0 opacity-0 overflow-hidden w-72"
      }
    `}>
      <div className="p-4 lg:p-6 border-b border-border/50 flex items-center justify-between gap-3 shrink-0">
        <div className="flex min-w-0 items-center gap-2.5">
          <NotebookMark />
          <h1 className="truncate font-serif text-2xl text-foreground">Study Notebook</h1>
        </div>
        <ThemeToggle />
      </div>

      <div className="flex-1 overflow-y-auto flex flex-col scrollbar-thin">
        {/* Chats Section */}
        <div className="p-4 border-b border-border/50 shrink-0">
          {isSelectingChats ? (
            <div className="flex items-center justify-between gap-2 px-1 mb-3 min-h-8">
              <span className="text-xs font-medium text-foreground tabular-nums truncate">
                {selectedCount === 0 ? 'Select notebooks' : `${selectedCount} selected`}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedChatIds(allChatsSelected ? new Set() : new Set(chats.map(c => c.id)))
                  }
                  className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/5 hover:text-foreground active:scale-[0.97]"
                >
                  {allChatsSelected ? 'None' : 'All'}
                </button>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={() => setConfirming('selected-notebooks')}
                  className="rounded-md px-2 py-1 text-xs font-medium text-destructive transition-[transform,background-color,opacity] duration-150 ease-out hover:bg-destructive/10 disabled:opacity-40 disabled:hover:bg-transparent active:scale-[0.97]"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={exitSelectionMode}
                  aria-label="Cancel selection"
                  title="Cancel (Esc)"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/5 hover:text-foreground active:scale-90"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between px-2 mb-3">
              <h2 className="text-sm font-medium text-muted-foreground">Notebooks</h2>
              <div className="flex items-center gap-1">
                {chats.length > 1 || chats[0]?.history?.length > 0 || chats[0]?.sources?.length > 0 ? (
                  <SectionMenu
                    label="More notebook actions"
                    buttonRef={notebooksMenuRef}
                    items={[
                      ...(chats.length > 1
                        ? [{
                            label: 'Select notebooks…',
                            destructive: false,
                            onSelect: () => {
                              setEditingChatId(null);
                              setSelectedChatIds(new Set());
                              setIsSelectingChats(true);
                            },
                          }]
                        : []),
                      { label: 'Delete all notebooks…', destructive: true, onSelect: () => setConfirming('notebooks') },
                    ]}
                  />
                ) : null}
                <button onClick={onCreateChat} className="flex h-8 w-8 items-center justify-center rounded-md text-foreground transition-[transform,background-color] duration-150 ease-out hover:bg-foreground/5 active:scale-90" aria-label="New Notebook" title="New notebook">
                  <Plus className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          )}

          <AlertDialog open={confirming === 'notebooks'} onOpenChange={(open) => { if (!open) setConfirming(null); }}>
            <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); notebooksMenuRef.current?.focus(); }}>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete all notebooks?</AlertDialogTitle>
                <AlertDialogDescription>
                  Every notebook, with its messages, pages and PDFs, will be removed from this browser. This can’t be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={onDeleteAllChats} variant="destructive">
                  Delete all
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog open={confirming === 'selected-notebooks'} onOpenChange={(open) => { if (!open) setConfirming(null); }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Delete {selectedCount} {selectedCount === 1 ? 'notebook' : 'notebooks'}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  The selected {selectedCount === 1 ? 'notebook' : `${selectedCount} notebooks`}, with their messages, pages and PDFs, will be permanently removed. This can’t be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    onDeleteChats(Array.from(selectedChatIds));
                    exitSelectionMode();
                    setConfirming(null);
                  }}
                  variant="destructive"
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {chats.length > 5 && !isSelectingChats && (
            <div className="relative mb-2.5">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
              <input
                type="search"
                aria-label="Filter notebooks"
                placeholder="Filter notebooks…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 w-full rounded-lg border border-border bg-background/70 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground/30 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear notebook filter"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              )}
            </div>
          )}

          {visibleChats.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">No matching notebooks.</p>
          ) : (() => {
            const renderChatRow = (chat: Chat) => {
              const isSelected = selectedChatIds.has(chat.id);
              const isOrganizing = organizingChatId === chat.id;
              return (
              <li
                key={chat.id}
                className={`group relative flex items-center gap-1 rounded-lg pr-1 transition-colors ${
                  isSelectingChats
                    ? isSelected
                      ? 'bg-primary/10 text-foreground'
                      : 'text-foreground hover:bg-foreground/5'
                    : chat.id === activeChatId
                      ? 'bg-card text-foreground'
                      : 'text-foreground hover:bg-foreground/5'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {isSelectingChats ? (
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isSelected}
                      onClick={() => toggleChatSelection(chat.id)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-[transform,background-color] duration-150 ease-out active:scale-[0.99]"
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-[background-color,border-color] duration-150 ease-out ${
                          isSelected
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-background'
                        }`}
                      >
                        {isSelected && <Check className="h-3 w-3" strokeWidth={2.5} />}
                      </span>
                      {chat.accentDot && (
                        <span
                          aria-hidden="true"
                          data-accent-dot={chat.accentDot}
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${ACCENT_DOT_CLASS[chat.accentDot]}`}
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate" title={chat.title}>{chat.title}</span>
                    </button>
                  ) : editingChatId === chat.id ? (
                    <input
                      autoFocus
                      aria-label="Notebook name"
                      onFocus={e => e.target.select()}
                      className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
                      value={editTitle}
                      onChange={e => setEditTitle(e.target.value)}
                      onBlur={() => {
                        onRenameChat(chat.id, editTitle || chat.title);
                        setEditingChatId(null);
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          onRenameChat(chat.id, editTitle || chat.title);
                          setEditingChatId(null);
                        } else if (e.key === 'Escape') {
                          setEditingChatId(null);
                        }
                      }}
                      onClick={e => e.stopPropagation()}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSwitchChat(chat.id)}
                      aria-current={chat.id === activeChatId ? 'page' : undefined}
                      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-[transform,background-color] duration-150 ease-out active:scale-[0.99] ${chat.id === activeChatId ? 'font-medium' : ''}`}
                    >
                      {chat.accentDot && (
                        <span
                          aria-hidden="true"
                          data-accent-dot={chat.accentDot}
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${ACCENT_DOT_CLASS[chat.accentDot]}`}
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate" title={chat.title}>{chat.title}</span>
                    </button>
                  )}
                </div>

                {!isSelectingChats && (
                <div className={`flex shrink-0 items-center transition-opacity ${
                  isOrganizing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100'
                }`}>
                  <div className="relative" data-organize-popover>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={isOrganizing}
                      aria-label={`Organize ${chat.title}`}
                      title="Course folder & colour dot"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isOrganizing) {
                          setOrganizingChatId(null);
                        } else {
                          setFolderDraft(chat.folder ?? '');
                          setOrganizingChatId(chat.id);
                        }
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/10 hover:text-foreground active:scale-90"
                    >
                      <Folder className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                    {isOrganizing && (
                      <div
                        role="dialog"
                        aria-label={`Organize ${chat.title}`}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-0 top-8 z-30 w-56 rounded-lg border border-border bg-popover p-3 shadow-md animate-in fade-in zoom-in-95 duration-100 ease-out space-y-3"
                      >
                        <div className="space-y-1.5">
                          <label htmlFor={`folder-input-${chat.id}`} className="block text-xs font-medium text-foreground">
                            Course / folder
                          </label>
                          <div className="flex gap-1.5">
                            <input
                              id={`folder-input-${chat.id}`}
                              autoFocus
                              type="text"
                              value={folderDraft}
                              onChange={(e) => setFolderDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  onUpdateChatMeta(chat.id, { folder: folderDraft.trim() || null });
                                  setOrganizingChatId(null);
                                }
                              }}
                              placeholder="e.g. CS 370"
                              className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground/30 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateChatMeta(chat.id, { folder: folderDraft.trim() || null });
                                setOrganizingChatId(null);
                              }}
                              className="h-7 shrink-0 rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground transition-transform duration-150 ease-out active:scale-95"
                            >
                              Save
                            </button>
                          </div>
                          {existingFolders.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {existingFolders.map((name) => (
                                <button
                                  key={name}
                                  type="button"
                                  onClick={() => {
                                    onUpdateChatMeta(chat.id, { folder: name });
                                    setOrganizingChatId(null);
                                  }}
                                  className={`rounded px-1.5 py-0.5 text-xs transition-colors ${
                                    chat.folder === name
                                      ? 'bg-primary/15 text-primary font-medium'
                                      : 'bg-muted text-muted-foreground hover:text-foreground'
                                  }`}
                                >
                                  {name}
                                </button>
                              ))}
                            </div>
                          )}
                          {chat.folder && (
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateChatMeta(chat.id, { folder: null });
                                setOrganizingChatId(null);
                              }}
                              className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
                            >
                              Remove from folder
                            </button>
                          )}
                        </div>

                        <div className="space-y-1.5 border-t border-border pt-2.5">
                          <span className="block text-xs font-medium text-foreground">Accent dot</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label="No accent dot"
                              aria-pressed={!chat.accentDot}
                              onClick={() => onUpdateChatMeta(chat.id, { accentDot: null })}
                              className={`flex h-6 w-6 items-center justify-center rounded-md border text-xs transition-[transform,border-color] duration-150 ease-out active:scale-90 ${
                                !chat.accentDot ? 'border-primary text-foreground' : 'border-border text-muted-foreground hover:border-foreground/30'
                              }`}
                            >
                              <X className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                            {ACCENT_DOT_OPTIONS.map((opt) => (
                              <button
                                key={opt.value}
                                type="button"
                                aria-label={`${opt.label} accent dot`}
                                aria-pressed={chat.accentDot === opt.value}
                                onClick={() => onUpdateChatMeta(chat.id, { accentDot: opt.value })}
                                className={`flex h-6 w-6 items-center justify-center rounded-md border transition-[transform,border-color] duration-150 ease-out active:scale-90 ${
                                  chat.accentDot === opt.value ? 'border-primary bg-primary/10' : 'border-border hover:border-foreground/30'
                                }`}
                              >
                                <span className={`h-2.5 w-2.5 rounded-full ${opt.dotClass}`} />
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  <button onClick={(e) => { e.stopPropagation(); setEditingChatId(chat.id); setEditTitle(chat.title); }} className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/10 hover:text-foreground active:scale-90" aria-label={`Rename ${chat.title}`} title="Rename">
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button onClick={(e) => e.stopPropagation()} className="flex h-7 w-7 items-center justify-center rounded-md text-destructive transition-[transform,background-color] duration-150 ease-out hover:bg-destructive/10 active:scale-90" aria-label={`Delete ${chat.title}`} title="Delete">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent onClick={(e) => e.stopPropagation()} className="max-h-[85vh] overflow-y-auto w-[90vw] max-w-lg">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this notebook?</AlertDialogTitle>
                        <AlertDialogDescription className="break-words max-h-60 overflow-y-auto">
                          <span className="font-semibold text-foreground">“{chat.title}”</span> and its messages, pages and PDFs will be removed from this browser. This can’t be undone.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel onClick={(e) => e.stopPropagation()}>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={(e) => { e.stopPropagation(); onDeleteChat(chat.id); }} variant="destructive">
                          Delete
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
                )}
              </li>
              );
            };

            return (
              <div className="space-y-3">
                {folderGroups.map((group) => {
                  const isCollapsed = !normalizedQuery && collapsedFolders.has(group.name);
                  return (
                    <div key={group.name} data-folder-group={group.name} className="space-y-1">
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleFolderCollapsed(group.name)}
                        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        )}
                        <span className="min-w-0 flex-1 truncate">{group.name}</span>
                        <span className="shrink-0 tabular-nums">{group.items.length}</span>
                      </button>
                      {!isCollapsed && (
                        <ul className="space-y-1 pl-2">
                          {group.items.map(renderChatRow)}
                        </ul>
                      )}
                    </div>
                  );
                })}
                {unfiledChats.length > 0 && (
                  <ul className="space-y-1">
                    {unfiledChats.map(renderChatRow)}
                  </ul>
                )}
              </div>
            );
          })()}
        </div>

        {activeChat && <MaterialsPanel sources={activeChat.sources} onSetSources={onSetSources} />}
      </div>

      {saveFailed && <p role="status" className="shrink-0 border-t border-border/50 px-4 py-2 text-xs text-destructive">Not saved yet. Trying again…</p>}
      <AccountBar />
    </aside>
  );
}


















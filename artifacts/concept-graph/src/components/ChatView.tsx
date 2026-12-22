import React, { useRef, useLayoutEffect, useCallback, useEffect } from 'react';
import type { StudyModel } from '@workspace/api-client-react';
import { Chat, HistoryItem } from '@/lib/db';
import { SelectableAnswer } from './SelectableAnswer';
import { MarkdownRenderer } from './MarkdownRenderer';
import {
  Bookmark,
  Eye,
  EyeOff,
  Mic,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  RotateCcw,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import { DEMO_SOURCE_ID } from '@/lib/demo';
import { SourcesCited } from './SourcesCited';
import { PenWriter } from './PenWriter';
import { Reveal } from './Reveal';
import { useVoice } from './VoiceProvider';
import { ModelPicker } from './ModelPicker';
import { VoiceBannerDock } from './VoiceBanner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/use-auth';
import { useStudyAnswer } from '@/hooks/use-study-stream';
import { FailureActions, failureMessage, StreamingAnswer } from './StreamingAnswer';

interface ChatViewProps {
  chat: Chat;
  model: StudyModel;
  onModelChange: (model: StudyModel) => void;
  /** Every chat stays mounted while hidden; only the one on screen shows the voice bar */
  isVisible: boolean;
  onAddHistory: (items: HistoryItem[]) => void;
  onRemoveHistory?: (itemId: string) => void;
  onRemoveHistoryItems?: (itemIds: string[]) => void;
  onUpdateHistoryItem?: (itemId: string, updater: (item: HistoryItem) => HistoryItem) => void;
  onRename: (title: string) => void;
  onTermClick: (term: string, contextSnippet: string) => void;
  onFollowUp: (selectedText: string, question: string, answerContext: string) => void;
  onAddSources: (sources: any[]) => void;
  onOpenDemo: () => void;
}

export const ChatView = React.memo(function ChatView({ chat, model, onModelChange, isVisible, onAddHistory, onRemoveHistory, onRemoveHistoryItems, onUpdateHistoryItem, onRename, onTermClick, onFollowUp, onAddSources, onOpenDemo }: ChatViewProps) {
  const { user } = useAuth();
  const voice = useVoice();
  const isVoiceSupported = !!voice?.isSupported;
  const isListening = !!voice?.isListening;
  const [prompt, setPrompt] = React.useState('');
  const [expandedMessages, setExpandedMessages] = React.useState<Set<string>>(new Set());
  const [editingItemId, setEditingItemId] = React.useState<string | null>(null);
  const [draftTitle, setDraftTitle] = React.useState('');
  const [draftMarkdown, setDraftMarkdown] = React.useState('');
  const [editorMode, setEditorMode] = React.useState<'write' | 'preview'>('write');
  const [openMenuItemId, setOpenMenuItemId] = React.useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const answer = useStudyAnswer();
  // Set while the question being answered is the one that named the notebook, so stopping it can undo that
  const namedByPendingRef = useRef(false);
  // Answers that were watched as they streamed in have nothing left to reveal
  const streamedRef = useRef(new Set<string>());
  const pendingUserMsgIdRef = useRef<string | null>(null);
  const pendingPromptTextRef = useRef<string>('');
  const isDemo = chat.sources.some(source => source.id === DEMO_SOURCE_ID);
  // Only messages that arrive while the chat is open animate in; reopening a chat shows its history as it was
  const openedAtRef = useRef(Date.now());
  const enters = (item: HistoryItem) => item.timestamp > openedAtRef.current;

  /** Takes the pending question back out of the notebook and returns its text to the composer */
  const withdrawQuestion = () => {
    if (pendingUserMsgIdRef.current && onRemoveHistory) {
      onRemoveHistory(pendingUserMsgIdRef.current);
      const restored = pendingPromptTextRef.current;
      // Don't overwrite something typed since
      if (restored) setPrompt((current) => current || restored);
      if (namedByPendingRef.current) onRename('New Session');
    }
    pendingUserMsgIdRef.current = null;
    pendingPromptTextRef.current = '';
    namedByPendingRef.current = false;
  };

  const handleCancel = () => {
    answer.stop();
    withdrawQuestion();
  };

  React.useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && answer.isPending) {
        handleCancel();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [answer.isPending]);

  useLayoutEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer) return;

    // The demo should open on its question, not scrolled past the answer
    scrollContainer.scrollTop = isDemo ? 0 : scrollContainer.scrollHeight;
  }, [chat.id]);

  useEffect(() => {
    if (!openMenuItemId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-card-menu]')) {
        setOpenMenuItemId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuItemId(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuItemId]);

  const startEditingItem = (item: HistoryItem) => {
    setOpenMenuItemId(null);
    setEditingItemId(item.id);
    setEditorMode('write');
    if (item.type === 'note') {
      setDraftTitle(item.noteTitle ?? 'Personal note');
      setDraftMarkdown(item.content);
    } else {
      setDraftTitle(item.explanation?.title ?? item.content);
      setDraftMarkdown(item.explanation?.answerMarkdown ?? '');
    }
  };

  const cancelEditingItem = (item: HistoryItem) => {
    setEditingItemId(null);
    if (item.type === 'note' && !item.content.trim() && !draftMarkdown.trim()) {
      onRemoveHistory?.(item.id);
    }
  };

  const saveEditingItem = (item: HistoryItem) => {
    const nextTitle = draftTitle.trim() || (item.type === 'note' ? 'Personal note' : (item.explanation?.title ?? 'Study Explanation'));
    const nextBody = draftMarkdown.trim();
    if (item.type === 'note' && !nextBody) {
      setEditingItemId(null);
      onRemoveHistory?.(item.id);
      return;
    }
    onUpdateHistoryItem?.(item.id, (current) => {
      if (current.type === 'note') {
        return {
          ...current,
          noteTitle: nextTitle,
          content: nextBody,
          editedAt: Date.now(),
        };
      }
      if (!current.explanation) return current;
      const originalTitle = current.originalTitle ?? current.explanation.title;
      const originalAnswerMarkdown = current.originalAnswerMarkdown ?? current.explanation.answerMarkdown;
      return {
        ...current,
        content: nextTitle,
        originalTitle,
        originalAnswerMarkdown,
        editedAt: Date.now(),
        explanation: {
          ...current.explanation,
          title: nextTitle,
          answerMarkdown: nextBody,
        },
      };
    });
    setEditingItemId(null);
  };

  const handleResetToOriginal = (item: HistoryItem) => {
    setOpenMenuItemId(null);
    onUpdateHistoryItem?.(item.id, (current) => {
      if (current.type !== 'ai' || !current.explanation || current.originalAnswerMarkdown === undefined) {
        return current;
      }
      const restoredTitle = current.originalTitle ?? current.explanation.title;
      return {
        ...current,
        content: restoredTitle,
        originalTitle: undefined,
        originalAnswerMarkdown: undefined,
        editedAt: undefined,
        explanation: {
          ...current.explanation,
          title: restoredTitle,
          answerMarkdown: current.originalAnswerMarkdown,
        },
      };
    });
  };

  const handleAddPersonalNote = () => {
    const noteId = crypto.randomUUID();
    const newNote: HistoryItem = {
      id: noteId,
      type: 'note',
      noteTitle: 'Personal note',
      content: '',
      timestamp: Date.now(),
    };
    onAddHistory([newNote]);
    setEditingItemId(noteId);
    setDraftTitle('Personal note');
    setDraftMarkdown('');
    setEditorMode('write');
    requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  const handleDeleteTurn = (item: HistoryItem, index: number) => {
    setOpenMenuItemId(null);
    if (editingItemId === item.id) setEditingItemId(null);
    const idsToRemove = [item.id];
    if (item.type === 'ai' && index > 0 && chat.history[index - 1]?.type === 'user') {
      idsToRemove.push(chat.history[index - 1].id);
    }
    if (onRemoveHistoryItems) {
      onRemoveHistoryItems(idsToRemove);
    } else {
      for (const id of idsToRemove) onRemoveHistory?.(id);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items);
    const imageItems = items.filter(item => item.type.startsWith('image/'));
    
    if (imageItems.length > 0) {
      e.preventDefault();
      const newSources = [];
      for (const item of imageItems) {
        const file = item.getAsFile();
        if (!file) continue;
        
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        
        newSources.push({
          id: crypto.randomUUID(),
          name: file.name || `Pasted Image ${new Date().toLocaleTimeString()}`,
          type: 'image' as const,
          text: `[Pasted Image: ${file.name || 'image'}]`,
          base64Data: base64,
          mimeType: file.type,
          pageCount: 1,
          pages: [{ pageNumber: 1, text: `[Pasted Image: ${file.name || 'image'}]` }]
        });
      }
      onAddSources(newSources);
    }
  };

  /** Asks a question already in the notebook, given what came before it */
  const askAbout = (question: HistoryItem, before: HistoryItem[]) => {
    pendingUserMsgIdRef.current = question.id;
    pendingPromptTextRef.current = question.content;

    // The last two turns are enough to follow up on
    const historyContext = before
      .slice(-4)
      .map(item => `${item.type === 'user' ? 'User' : 'AI'}: ${item.type === 'user' ? item.content : item.explanation?.answerMarkdown || ''}`)
      .join('\n\n');
    const prompt = historyContext
      ? `PREVIOUS CHAT HISTORY FOR CONTEXT:\n${historyContext}\n\nCURRENT QUESTION:\n${question.content}`
      : question.content;

    void answer.start({ prompt, model, sources: chat.sources }, {
      success: (data) => {
        pendingUserMsgIdRef.current = null;
        pendingPromptTextRef.current = '';
        namedByPendingRef.current = false;
        const id = crypto.randomUUID();
        streamedRef.current.add(id);
        onAddHistory([{ id, type: 'ai', content: data.title, explanation: data, timestamp: Date.now() }]);
      },
      failure: ({ code }) => {
        // Settings has opened on the plan; the question goes back to the composer for afterwards
        if (code === 'quota_exceeded' || code === 'pro_model_required') {
          answer.stop();
          withdrawQuestion();
        }
      },
    });
  };

  // A question with no answer after it: its request failed, or the page was closed before it finished
  const lastItem = chat.history[chat.history.length - 1];
  const unanswered = lastItem?.type === 'user' && !answer.isPending ? lastItem : null;
  const retryUnanswered = () => unanswered && askAbout(unanswered, chat.history.slice(0, -1));

  // A spoken question leaves the textarea alone, so a draft being typed isn't wiped
  const submitQuestion = useCallback((questionText: string, spoken = false) => {
    if (answer.isPending) return;
    const isDefaultPrompt = !questionText.trim() && chat.sources.length > 0;
    if (!questionText.trim() && chat.sources.length === 0) return;

    const actualPrompt = isDefaultPrompt ? "Explain the key concepts of the uploaded lectures." : questionText.trim();
    
    const userMessage: HistoryItem = {
      id: crypto.randomUUID(),
      type: 'user',
      content: actualPrompt,
      timestamp: Date.now()
    };

    onAddHistory([userMessage]);
    if (chat.history.length === 0 && chat.title === 'New Session') {
      const trimmed = actualPrompt.trim();
      const firstLine = trimmed.split('\n')[0];
      const title = firstLine.length > 50 ? `${firstLine.slice(0, 50).trim()}...` : firstLine;
      onRename(title || 'Untitled Session');
      namedByPendingRef.current = true;
    }

    if (!spoken) setPrompt('');
    askAbout(userMessage, chat.history);

    setTimeout(() => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({
          top: scrollContainerRef.current.scrollHeight,
          behavior: 'smooth'
        });
      }
    }, 50);
  }, [chat.history, chat.sources, chat.title, answer.isPending, model, onAddHistory, onRename]);

  // Questions asked by voice arrive from the page-level listener, so they work whichever tab was active when asked
  const submitQuestionRef = useRef(submitQuestion);
  submitQuestionRef.current = submitQuestion;
  useEffect(() => {
    const onVoiceAsk = (event: Event) => {
      const { chatId, text } = (event as CustomEvent<{ chatId: string; text: string }>).detail;
      if (chatId === chat.id) submitQuestionRef.current(text, true);
    };
    window.addEventListener('voice-ask', onVoiceAsk);
    return () => window.removeEventListener('voice-ask', onVoiceAsk);
  }, [chat.id]);

  const handleSubmit = () => {
    submitQuestion(prompt);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
    if (e.key === 'Escape' && answer.isPending) {
      e.preventDefault();
      handleCancel();
    }
  };

  return (
    <div
      ref={scrollContainerRef}
      
      className="flex-1 min-w-0 min-h-0 overflow-y-auto scroll-smooth flex flex-col relative"
    >
      <div className="p-4 md:p-8 flex-1">
        <div className="max-w-[46rem] mx-auto space-y-10 pb-32">
          {chat.history.length === 0 ? (
            <div className="mx-auto flex min-h-[50vh] max-w-xl flex-col justify-center">
              <Reveal once={`welcome:${chat.id}`}>
                <div className="space-y-3 mb-6">
                  <h2 className="font-serif text-3xl md:text-4xl font-semibold tracking-[-0.015em] text-foreground">
                    {chat.title === 'New Session' ? 'Begin your session.' : chat.title}
                  </h2>
                  <p className="text-base md:text-lg leading-relaxed text-muted-foreground">
                    Add lecture PDFs or images in the sidebar, then ask a question. Leave the box empty and press Send to get a summary of key concepts instead.
                  </p>
                </div>

                <div className="mb-8 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-border/60 bg-card/60 p-4 transition-colors hover:border-border hover:bg-card">
                    <h3 className="text-sm font-semibold text-foreground mb-1">Click underlined terms</h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Opens a dedicated page explaining the concept simply, with prerequisites it builds upon.
                    </p>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-card/60 p-4 transition-colors hover:border-border hover:bg-card">
                    <h3 className="text-sm font-semibold text-foreground mb-1">Highlight &amp; ask follow-up</h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Select any passage, then choose Ask about this.
                    </p>
                  </div>
                </div>

                {onOpenDemo && (
                  <Button variant="outline" onClick={onOpenDemo} className="self-start gap-2 shadow-xs">
                    Explore the demo notebook
                  </Button>
                )}
              </Reveal>
            </div>
          ) : (
            <>
            {isDemo && (
              <div className="rounded-xl bg-accent/60 px-5 py-4 text-sm leading-relaxed text-foreground" data-testid="demo-banner">
                <p>
                  <span className="font-semibold">This is a demo notebook with pre-written answers.</span>{' '}
                  Click an underlined term to open its concept page, or highlight any text to ask a follow-up.{' '}
                  {user ? (
                    'Ask your own question below or start a new notebook in the sidebar.'
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => window.dispatchEvent(new CustomEvent('open-auth', { detail: { mode: 'signup' } }))}
                        className="font-semibold text-accent-foreground underline decoration-accent-foreground/40 underline-offset-4 hover:decoration-accent-foreground"
                      >
                        Sign up for 15 free questions
                      </button>{' '}
                      or{' '}
                      <button
                        type="button"
                        onClick={() => window.dispatchEvent(new CustomEvent('open-settings', { detail: { tab: 'api' } }))}
                        className="font-semibold text-accent-foreground underline decoration-accent-foreground/40 underline-offset-4 hover:decoration-accent-foreground"
                      >
                        add an API key
                      </button>{' '}
                      to ask your own.
                    </>
                  )}
                </p>
              </div>
            )}
            {chat.history.map((item, itemIndex) => (
              <div key={item.id} className={`flex w-full ${item.type === 'user' ? 'justify-end' : 'justify-start'}`}>
                {item.type === 'user' ? (() => {
                  const isLongMessage = item.content.length > 260 || item.content.split('\n').length > 4;
                  const isExpanded = expandedMessages.has(item.id);
                  return (
                    <Reveal
                      once={item.id}
                      play={enters(item)}
                      effect="animate-in fade-in slide-in-from-bottom-1 duration-200 ease-out"
                      className="max-w-[85%] rounded-2xl rounded-br-sm border border-border/70 bg-muted px-5 py-3.5 text-foreground md:max-w-[75%]"
                    >
                      <p
                        className={`text-[1.0625rem] font-medium leading-relaxed break-words ${
                          !isExpanded && isLongMessage
                            ? 'line-clamp-4 whitespace-pre-line'
                            : 'whitespace-pre-wrap'
                        }`}
                      >
                        {item.content}
                      </p>
                      {isLongMessage && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMessages((prev) => {
                              const next = new Set(prev);
                              if (next.has(item.id)) next.delete(item.id);
                              else next.add(item.id);
                              return next;
                            })
                          }
                          className="mt-2 text-xs font-medium text-muted-foreground underline underline-offset-4 transition-[color,transform] duration-150 ease-out hover:text-foreground active:scale-[0.97]"
                        >
                          {isExpanded ? 'Collapse message' : 'Show full message'}
                        </button>
                      )}
                    </Reveal>
                  );
                })() : item.type === 'note' ? (() => {
                  const isEditing = editingItemId === item.id;
                  const isMenuOpen = openMenuItemId === item.id;
                  const titleText = item.noteTitle || 'Personal note';
                  return (
                    <div className="w-full">
                      <article
                        data-note-id={item.id}
                        className={`group/card rounded-2xl border border-border/70 bg-muted/35 px-5 py-6 md:px-10 md:py-8 transition-opacity duration-200 ease-out ${
                          item.hiddenInReader && !isEditing ? 'opacity-65' : ''
                        }`}
                      >
                        {isEditing ? (
                          <div className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3">
                              <input
                                type="text"
                                aria-label="Note title"
                                value={draftTitle}
                                onChange={(e) => setDraftTitle(e.target.value)}
                                placeholder="Note title"
                                className="min-w-0 flex-1 bg-transparent font-serif text-2xl font-semibold text-foreground outline-none placeholder:text-muted-foreground"
                              />
                              <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                                <button
                                  type="button"
                                  onClick={() => setEditorMode('write')}
                                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                                    editorMode === 'write' ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground'
                                  }`}
                                >
                                  Write
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditorMode('preview')}
                                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                                    editorMode === 'preview' ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground'
                                  }`}
                                >
                                  Preview
                                </button>
                              </div>
                            </div>
                            {editorMode === 'write' ? (
                              <Textarea
                                autoFocus
                                aria-label="Note content"
                                value={draftMarkdown}
                                onChange={(e) => setDraftMarkdown(e.target.value)}
                                onKeyDown={(e) => {
                                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                    e.preventDefault();
                                    saveEditingItem(item);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    cancelEditingItem(item);
                                  }
                                }}
                                placeholder="Write your own summary, formula sheet, or Markdown + $LaTeX$ notes…"
                                className="min-h-[160px] resize-y font-sans text-sm leading-relaxed"
                              />
                            ) : (
                              <div className="min-h-[160px] rounded-lg border border-border/60 bg-background/40 p-4">
                                {draftMarkdown.trim() ? (
                                  <MarkdownRenderer content={draftMarkdown} terms={[]} onTermClick={onTermClick} />
                                ) : (
                                  <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
                                )}
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-muted-foreground">Markdown &amp; $LaTeX$ supported · Ctrl+Enter to save</span>
                              <div className="flex items-center gap-2">
                                <Button size="sm" variant="ghost" onClick={() => cancelEditingItem(item)}>
                                  Cancel
                                </Button>
                                <Button size="sm" onClick={() => saveEditingItem(item)}>
                                  Save note
                                </Button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="mb-5 flex items-start justify-between gap-3 border-b border-border/50 pb-4">
                              <div className="min-w-0">
                                <h2 className="font-serif text-2xl font-semibold tracking-[-0.01em] text-foreground md:text-3xl">
                                  {titleText}
                                </h2>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                  <span>Personal note</span>
                                  {item.hiddenInReader && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>Hidden from Read Notebook</span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <div className={`flex shrink-0 items-center gap-1 transition-opacity duration-150 ${
                                item.pinned || isMenuOpen ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 [@media(hover:none)]:opacity-100'
                              }`}>
                                <button
                                  type="button"
                                  aria-pressed={!!item.pinned}
                                  aria-label={item.pinned ? 'Unpin note' : 'Pin note'}
                                  title={item.pinned ? 'Pinned to key takeaways' : 'Pin to key takeaways'}
                                  onClick={() => onUpdateHistoryItem?.(item.id, (cur) => ({ ...cur, pinned: !cur.pinned }))}
                                  className={`flex h-8 w-8 items-center justify-center rounded-md transition-[transform,background-color,color] duration-150 ease-out active:scale-90 ${
                                    item.pinned ? 'text-primary bg-primary/10' : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground'
                                  }`}
                                >
                                  <Bookmark className={`h-4 w-4 ${item.pinned ? 'fill-current' : ''}`} strokeWidth={1.75} />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Edit note"
                                  title="Edit note"
                                  onClick={() => startEditingItem(item)}
                                  className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/5 hover:text-foreground active:scale-90"
                                >
                                  <Pencil className="h-4 w-4" strokeWidth={1.75} />
                                </button>
                                <div className="relative" data-card-menu>
                                  <button
                                    type="button"
                                    aria-haspopup="menu"
                                    aria-expanded={isMenuOpen}
                                    aria-label="More note actions"
                                    onClick={() => setOpenMenuItemId(isMenuOpen ? null : item.id)}
                                    className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/5 hover:text-foreground active:scale-90"
                                  >
                                    <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
                                  </button>
                                  {isMenuOpen && (
                                    <div role="menu" className="absolute right-0 top-9 z-20 min-w-48 rounded-lg border border-border bg-popover p-1 shadow-md animate-in fade-in zoom-in-95 duration-100 ease-out">
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          setOpenMenuItemId(null);
                                          onUpdateHistoryItem?.(item.id, (cur) => ({ ...cur, hiddenInReader: !cur.hiddenInReader }));
                                        }}
                                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-foreground/5"
                                      >
                                        {item.hiddenInReader ? <Eye className="h-4 w-4" strokeWidth={1.75} /> : <EyeOff className="h-4 w-4" strokeWidth={1.75} />}
                                        {item.hiddenInReader ? 'Show in Read Notebook' : 'Hide from Read Notebook'}
                                      </button>
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => handleDeleteTurn(item, itemIndex)}
                                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive/10"
                                      >
                                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                                        Delete note
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                            <MarkdownRenderer content={item.content} terms={[]} onTermClick={onTermClick} />
                          </>
                        )}
                      </article>
                    </div>
                  );
                })() : (
                  <div className="w-full">
                    {item.explanation && (
                      item.explanation.title === 'Cancelled' ? (
                        <div className="rounded-xl border border-border/50 bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground italic">
                          Response was stopped.
                        </div>
                      ) : (() => {
                        const isEditing = editingItemId === item.id;
                        const isMenuOpen = openMenuItemId === item.id;
                        const hasOriginal = item.originalAnswerMarkdown !== undefined;
                        return (
                        <article
                          data-answer-id={item.id}
                          className={`group/card rounded-2xl border border-border/60 bg-card px-5 py-6 md:px-12 md:py-10 transition-opacity duration-200 ease-out ${
                            item.hiddenInReader && !isEditing ? 'opacity-65' : ''
                          }`}
                        >
                          {isEditing ? (
                            <div className="space-y-4">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3">
                                <input
                                  type="text"
                                  aria-label="Answer title"
                                  value={draftTitle}
                                  onChange={(e) => setDraftTitle(e.target.value)}
                                  className="min-w-0 flex-1 bg-transparent font-serif text-2xl font-semibold text-foreground outline-none md:text-3xl"
                                />
                                <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => setEditorMode('write')}
                                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                                      editorMode === 'write' ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                  >
                                    Write
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditorMode('preview')}
                                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                                      editorMode === 'preview' ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                  >
                                    Preview
                                  </button>
                                </div>
                              </div>
                              {editorMode === 'write' ? (
                                <Textarea
                                  autoFocus
                                  aria-label="Answer content"
                                  value={draftMarkdown}
                                  onChange={(e) => setDraftMarkdown(e.target.value)}
                                  onKeyDown={(e) => {
                                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                      e.preventDefault();
                                      saveEditingItem(item);
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      cancelEditingItem(item);
                                    }
                                  }}
                                  className="min-h-[240px] resize-y font-sans text-sm leading-relaxed"
                                />
                              ) : (
                                <div className="min-h-[240px] rounded-lg border border-border/60 bg-background/40 p-4">
                                  <MarkdownRenderer content={draftMarkdown} terms={item.explanation.terms} onTermClick={onTermClick} />
                                </div>
                              )}
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs text-muted-foreground">Ctrl+Enter to save · Esc to cancel</span>
                                <div className="flex items-center gap-2">
                                  <Button size="sm" variant="ghost" onClick={() => cancelEditingItem(item)}>
                                    Cancel
                                  </Button>
                                  <Button size="sm" onClick={() => saveEditingItem(item)}>
                                    Save changes
                                  </Button>
                                </div>
                              </div>
                            </div>
                          ) : (
                          /* The card is there at once and its text comes in, once per page load. A new answer and the
                             demo, which opens at the top, write themselves in; a saved notebook opens at its latest
                             answer, so its text fades in instead. */
                          <Reveal once={item.id} play={!streamedRef.current.has(item.id)} effect={enters(item) || isDemo ? undefined : 'animate-in fade-in duration-500 ease-out'}>
                          <SelectableAnswer
                            title={item.explanation.title}
                            header={
                              <div className="mb-6 flex items-start justify-between gap-4 border-b border-border/50 pb-4">
                                <div className="min-w-0">
                                  <h2 className="font-serif text-3xl font-semibold tracking-[-0.01em] text-foreground md:text-4xl">
                                    {item.explanation.title}
                                  </h2>
                                  {(hasOriginal || item.hiddenInReader) && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                      {hasOriginal && <span>Edited</span>}
                                      {hasOriginal && item.hiddenInReader && <span aria-hidden="true">·</span>}
                                      {item.hiddenInReader && <span>Hidden from Read Notebook</span>}
                                    </div>
                                  )}
                                </div>
                                <div className={`flex shrink-0 items-center gap-1 pt-1 transition-opacity duration-150 ${
                                  item.pinned || isMenuOpen ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 [@media(hover:none)]:opacity-100'
                                }`}>
                                  <button
                                    type="button"
                                    aria-pressed={!!item.pinned}
                                    aria-label={item.pinned ? 'Unpin answer' : 'Pin answer'}
                                    title={item.pinned ? 'Pinned to key takeaways' : 'Pin to key takeaways'}
                                    onClick={() => onUpdateHistoryItem?.(item.id, (cur) => ({ ...cur, pinned: !cur.pinned }))}
                                    className={`flex h-8 w-8 items-center justify-center rounded-md transition-[transform,background-color,color] duration-150 ease-out active:scale-90 ${
                                      item.pinned ? 'text-primary bg-primary/10' : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground'
                                    }`}
                                  >
                                    <Bookmark className={`h-4 w-4 ${item.pinned ? 'fill-current' : ''}`} strokeWidth={1.75} />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Edit answer"
                                    title="Edit answer"
                                    onClick={() => startEditingItem(item)}
                                    className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/5 hover:text-foreground active:scale-90"
                                  >
                                    <Pencil className="h-4 w-4" strokeWidth={1.75} />
                                  </button>
                                  <div className="relative" data-card-menu>
                                    <button
                                      type="button"
                                      aria-haspopup="menu"
                                      aria-expanded={isMenuOpen}
                                      aria-label="More answer actions"
                                      onClick={() => setOpenMenuItemId(isMenuOpen ? null : item.id)}
                                      className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/5 hover:text-foreground active:scale-90"
                                    >
                                      <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
                                    </button>
                                    {isMenuOpen && (
                                      <div role="menu" className="absolute right-0 top-9 z-20 min-w-52 rounded-lg border border-border bg-popover p-1 shadow-md animate-in fade-in zoom-in-95 duration-100 ease-out">
                                        <button
                                          type="button"
                                          role="menuitem"
                                          onClick={() => {
                                            setOpenMenuItemId(null);
                                            onUpdateHistoryItem?.(item.id, (cur) => ({ ...cur, hiddenInReader: !cur.hiddenInReader }));
                                          }}
                                          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-foreground/5"
                                        >
                                          {item.hiddenInReader ? <Eye className="h-4 w-4" strokeWidth={1.75} /> : <EyeOff className="h-4 w-4" strokeWidth={1.75} />}
                                          {item.hiddenInReader ? 'Show in Read Notebook' : 'Hide from Read Notebook'}
                                        </button>
                                        {hasOriginal && (
                                          <button
                                            type="button"
                                            role="menuitem"
                                            onClick={() => handleResetToOriginal(item)}
                                            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-foreground/5"
                                          >
                                            <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
                                            Reset to original
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          role="menuitem"
                                          onClick={() => handleDeleteTurn(item, itemIndex)}
                                          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive/10"
                                        >
                                          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                                          Delete turn
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            }
                            content={item.explanation.answerMarkdown}
                            terms={item.explanation.terms}
                            onTermClick={onTermClick}
                            onFollowUp={onFollowUp}
                          />
                          <SourcesCited refs={item.explanation.sourceRefs} />
                          </Reveal>
                          )}
                        </article>
                        );
                      })()
                    )}
                  </div>
                )}
              </div>
            ))}
            </>
          )}

          {answer.isPending && answer.partial?.answerMarkdown && <StreamingAnswer partial={answer.partial} />}

          {answer.isPending && !answer.partial?.answerMarkdown && (
            <div className="flex w-full justify-start" role="status">
              <div className="flex items-center gap-3 rounded-2xl rounded-bl-sm bg-muted px-5 py-4 text-muted-foreground animate-in fade-in duration-300 ease-out">
                <PenWriter variant="line" className="shrink-0" />
                {chat.sources.length > 0 ? 'Reading your materials…' : 'Thinking…'}
              </div>
            </div>
          )}

          {unanswered && (
            <div role="alert" className="rounded-xl border border-border px-5 py-4 text-sm animate-in fade-in duration-200 ease-out">
              <p className="font-semibold text-foreground">
                {answer.failure?.code === 'missing_key' ? 'You need access to ask your own questions' : answer.failure ? 'The answer didn’t come through' : 'This question has no answer yet'}
              </p>
              {answer.failure && <p className="mt-1 text-muted-foreground">{failureMessage(answer.failure)}</p>}
              <div className="mt-3">
                <FailureActions failure={answer.failure} onRetry={retryUnanswered}>
                  <Button size="sm" variant="ghost" onClick={() => { answer.stop(); onRemoveHistory?.(unanswered.id); }}>
                    Delete question
                  </Button>
                </FailureActions>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="sticky bottom-0 mt-auto w-full bg-background/95 backdrop-blur-xs px-4 pb-4 pt-3">
        {isVisible && <VoiceBannerDock anchor="composer" />}
        <div className="relative mx-auto flex max-w-[46rem] items-end gap-2 sm:gap-3 rounded-2xl border border-border/80 bg-card p-2 shadow-[0_8px_30px_rgb(0,0,0,0.06)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.3)] transition-[border-color,box-shadow] duration-200 focus-within:border-foreground/30 focus-within:shadow-[0_12px_36px_rgb(0,0,0,0.1)] dark:focus-within:shadow-[0_12px_36px_rgb(0,0,0,0.4)]">
          <Textarea
            autoFocus
            aria-label={chat.sources.length > 0 ? 'Ask about your materials' : 'Ask a question'}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown} onPaste={handlePaste}
            placeholder={chat.sources.length > 0 ? "Ask about your materials..." : "Ask a question..."}
            className="min-h-[52px] max-h-48 resize-none border-0 bg-transparent px-3 sm:px-4 py-3.5 text-[1.0625rem] shadow-none focus-visible:outline-none focus-visible:ring-0 scrollbar-thin"
            rows={1}
          />
          {isVoiceSupported && (
            <Button
              type="button"
              size="icon"
              variant={isListening ? "default" : "ghost"}
              aria-label={isListening ? "Stop voice listening" : "Start voice listening"}
              title={isListening ? "Listening... (click to stop)" : "Voice input: hold to talk, or tap and speak (hold Ctrl+Space from the keyboard)"}
              // Held presses must not open the long-press menu or select text on touch screens
              className={`h-[52px] w-[52px] shrink-0 touch-manipulation select-none rounded-lg transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.97] [-webkit-touch-callout:none] ${
                isListening
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={voice?.micPointerDown}
              onPointerUp={voice?.micPointerUp}
              onPointerCancel={voice?.micPointerUp}
              // Keyboard and touch press the button by tap
              onClick={voice?.micClick}
            >
              <Mic className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          )}
          {answer.isPending ? (
            <Button size="icon" variant="outline" aria-label="Stop generating (Escape)" title="Stop (Esc)" className="h-[52px] w-[52px] shrink-0 rounded-lg border-border/80 bg-background" onClick={handleCancel}>
              <Square className="h-4 w-4 fill-current" aria-hidden="true" />
            </Button>
          ) : (
            <Button size="icon" aria-label="Send" className="h-[52px] w-[52px] shrink-0 rounded-lg" disabled={!prompt.trim() && chat.sources.length === 0} onClick={handleSubmit}>
              <Send className="ml-0.5 h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="mx-auto mt-2 flex max-w-[46rem] items-center gap-3 px-1 text-xs text-muted-foreground">
          <ModelPicker value={model} onChange={onModelChange} />
          <button
            type="button"
            onClick={handleAddPersonalNote}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-muted hover:text-foreground active:scale-95"
          >
            <NotebookPen className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Add note</span>
          </button>
          <span className="hidden min-w-0 flex-1 truncate md:block">Highlight any part of an answer to ask a follow-up about that passage.</span>
          {isVoiceSupported && (
            <span className="hidden shrink-0 items-center gap-1.5 lg:inline-flex">
              <Mic className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> Hold Ctrl+Space to talk
            </span>
          )}
        </div>
      </div>
    </div>
  );
}, (prev, next) => prev.chat.history === next.chat.history && prev.chat.sources === next.chat.sources && prev.chat.title === next.chat.title && prev.model === next.model && prev.isVisible === next.isVisible);


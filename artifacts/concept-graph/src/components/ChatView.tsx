import React, { useRef, useLayoutEffect, useCallback, useEffect } from 'react';
import type { StudyModel } from '@workspace/api-client-react';
import { Chat, HistoryItem } from '@/lib/db';
import { buildConceptMap } from '@workspace/study-core';
import { DEMO_SOURCE_ID } from '@/lib/demo';
import { mapPagesOf } from '@/lib/map-pages';
import { AnswerPath } from './AnswerPath';
import { Composer } from './Composer';
import { DemoBanner, QuestionBubble, Welcome } from './ChatParts';
import { NotebookCard } from './NotebookCard';
import { PenWriter } from './PenWriter';
import { Reveal } from './Reveal';
import { Button } from '@/components/ui/button';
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
  onRemoveHistoryItems: (itemIds: string[]) => void;
  onUpdateHistoryItem: (itemId: string, updater: (item: HistoryItem) => HistoryItem) => void;
  onRename: (title: string) => void;
  onTermClick: (term: string, contextSnippet: string) => void;
  onFollowUp: (selectedText: string, question: string, answerContext: string) => void;
  onAddSources: (sources: any[]) => void;
  onOpenDemo: () => void;
  onShowMap: () => void;
}

export const ChatView = React.memo(function ChatView({ chat, model, onModelChange, isVisible, onAddHistory, onRemoveHistory, onRemoveHistoryItems, onUpdateHistoryItem, onRename, onTermClick, onFollowUp, onAddSources, onOpenDemo, onShowMap }: ChatViewProps) {
  const [prompt, setPrompt] = React.useState('');
  const [newNoteId, setNewNoteId] = React.useState<string | null>(null);
  const map = React.useMemo(() => buildConceptMap(mapPagesOf(chat)), [chat.history, chat.tabs, chat.sources]);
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

  const addNote = () => {
    const noteId = crypto.randomUUID();
    const newNote: HistoryItem = {
      id: noteId,
      type: 'note',
      noteTitle: 'Personal note',
      content: '',
      timestamp: Date.now(),
    };
    setNewNoteId(noteId);
    onAddHistory([newNote]);
    requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  // An answer goes together with its question
  const deleteCard = (item: HistoryItem, index: number) => {
    const before = chat.history[index - 1];
    onRemoveHistoryItems(item.type === 'ai' && before?.type === 'user' ? [item.id, before.id] : [item.id]);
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

  return (
    <div
      ref={scrollContainerRef}
      className="flex-1 min-w-0 min-h-0 overflow-y-auto scroll-smooth flex flex-col relative"
    >
      <div className="p-4 md:p-8 flex-1">
        <div className="max-w-[46rem] mx-auto space-y-10 pb-32">
          {chat.history.length === 0 ? (
            <Welcome chat={chat} onOpenDemo={onOpenDemo} />
          ) : (
            <>
            {isDemo && <DemoBanner />}
            {chat.history.map((item, index) => (
              <div key={item.id} className={`flex w-full ${item.type === 'user' ? 'justify-end' : 'justify-start'}`}>
                {item.type === 'user' ? (
                  <QuestionBubble item={item} enters={enters(item)} />
                ) : item.explanation?.title === 'Cancelled' ? (
                  <div className="w-full rounded-xl border border-border/50 bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground italic">
                    Response was stopped.
                  </div>
                ) : (item.type === 'note' || item.explanation) && (
                  <NotebookCard
                    item={item}
                    startsEditing={item.id === newNoteId}
                    onUpdate={(updater) => onUpdateHistoryItem(item.id, updater)}
                    onDelete={() => deleteCard(item, index)}
                    onTermClick={onTermClick}
                    onFollowUp={onFollowUp}
                    path={<AnswerPath map={map} answerId={item.id} onOpenConcept={onTermClick} onShowMap={onShowMap} />}
                    /* The card is there at once and its text comes in, once per page load. A new answer and the
                       demo, which opens at the top, write themselves in; a saved notebook opens at its latest
                       answer, so its text fades in instead. */
                    wrapAnswer={(answer) => (
                      <Reveal once={item.id} play={!streamedRef.current.has(item.id)} effect={enters(item) || isDemo ? undefined : 'animate-in fade-in duration-500 ease-out'}>
                        {answer}
                      </Reveal>
                    )}
                  />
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

      <Composer
        value={prompt}
        onChange={setPrompt}
        hasSources={chat.sources.length > 0}
        isPending={answer.isPending}
        showsVoiceBar={isVisible}
        model={model}
        onModelChange={onModelChange}
        onSend={() => submitQuestion(prompt)}
        onStop={handleCancel}
        onAddNote={addNote}
        onAddSources={onAddSources}
      />
    </div>
  );
}, (prev, next) => prev.chat.history === next.chat.history && prev.chat.tabs === next.chat.tabs && prev.chat.sources === next.chat.sources && prev.chat.title === next.chat.title && prev.model === next.model && prev.isVisible === next.isVisible);


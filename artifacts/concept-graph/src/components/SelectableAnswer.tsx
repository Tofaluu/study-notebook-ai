import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ExplainableTerm } from '@workspace/api-client-react';
import { MessageSquareText, Send, X } from 'lucide-react';
import { distanceDown } from '@/lib/find-place';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { useLeavePlace } from './ReadingPlace';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

interface SelectableAnswerProps {
  title: string;
  content: string;
  terms?: ExplainableTerm[];
  prerequisiteTerms?: string[];
  onTermClick: (term: string, contextSnippet: string) => void;
  onFollowUp?: (selectedText: string, question: string, answerContext: string) => void;
  headingIdPrefix?: string;
  header?: React.ReactNode;
}

interface SelectionPosition {
  left: number;
  top: number;
}

function extractReadableSelection(range: Range, fallback: string) {
  const fragment = range.cloneContents();
  const renderedMath = fragment.querySelectorAll('.katex');

  if (renderedMath.length === 0) return fallback.trim();

  renderedMath.forEach((element) => {
    const accessibleMath = element.querySelector('.katex-mathml')?.textContent?.trim();
    const readableMath = accessibleMath || element.textContent?.trim() || '';
    element.replaceWith(document.createTextNode(` ${readableMath} `));
  });

  return (fragment.textContent ?? fallback)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function SelectableAnswer({
  title,
  content,
  terms,
  prerequisiteTerms,
  onTermClick,
  onFollowUp,
  headingIdPrefix,
  header,
}: SelectableAnswerProps) {
  const answerRef = useRef<HTMLDivElement>(null);
  const leavePlace = useLeavePlace();
  const selectedRangeRef = useRef<Range | null>(null);
  const [selectedText, setSelectedText] = useState('');
  const [wasTrimmed, setWasTrimmed] = useState(false);
  const [question, setQuestion] = useState('');
  /** Where the "Ask about this" button floats while a passage is highlighted */
  const [offer, setOffer] = useState<SelectionPosition | null>(null);
  const [position, setPosition] = useState<SelectionPosition | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const isAskingRef = useRef(false);
  isAskingRef.current = position !== null;

  const onTermClickRef = useRef(onTermClick);
  onTermClickRef.current = onTermClick;
  // Drawing the text again would clear what is highlighted in it, so showing the button must not do that
  const answer = useMemo(
    () => (
      <MarkdownRenderer
        content={content}
        terms={terms}
        prerequisiteTerms={prerequisiteTerms}
        onTermClick={(term, contextSnippet) => onTermClickRef.current(term, contextSnippet)}
        headingIdPrefix={headingIdPrefix}
      />
    ),
    [content, terms, prerequisiteTerms, headingIdPrefix],
  );

  // Selection events cover the mouse, touch handles and Shift+arrow keys alike
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isPointerDown = false;

    const readSelection = () => {
      if (isAskingRef.current) return;
      const selection = window.getSelection();
      const container = answerRef.current;
      const range = selection && selection.rangeCount > 0 && !selection.isCollapsed ? selection.getRangeAt(0) : null;
      const isInside = !!range && !!container && (container.contains(range.startContainer) || container.contains(range.endContainer));
      const text = isInside ? extractReadableSelection(range, selection!.toString()) : '';
      if (!isInside || text.length < 2) {
        selectedRangeRef.current = null;
        setOffer(null);
        return;
      }
      selectedRangeRef.current = range.cloneRange();
      setSelectedText(text.slice(0, 3000));
      setWasTrimmed(text.length > 3000);

      const rects = range.getClientRects();
      const last = rects[rects.length - 1] ?? range.getBoundingClientRect();
      setOffer({
        left: Math.min(Math.max(last.right, 90), window.innerWidth - 90),
        top: Math.min(Math.max(last.bottom + 8, 60), window.innerHeight - 56),
      });
    };
    const readSoon = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(readSelection, delay);
    };
    // Wait for the drag to finish, so the button doesn't chase the cursor
    const onSelectionChange = () => !isPointerDown && readSoon(250);
    const onPointerDown = () => { isPointerDown = true; };
    const onPointerUp = () => { isPointerDown = false; readSoon(0); };
    const onScroll = () => setOffer(null);
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && closePrompt();

    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerUp);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerUp);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const closePrompt = () => {
    if (!isAskingRef.current && !selectedRangeRef.current) return;
    setSelectedText('');
    setQuestion('');
    setPosition(null);
    setOffer(null);
    setWasTrimmed(false);
    selectedRangeRef.current = null;
    window.getSelection()?.removeAllRanges();
  };



  const handleModalDragStart = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const target = e.target as HTMLElement;
    if (target.closest('textarea') || target.closest('button')) return;
    if (!position || !modalRef.current) return;

    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;

    // Read exact pixels to avoid string parsing issues, or just use offsetLeft/Top
    const startLeft = position.left;
    const startTop = position.top;

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!modalRef.current) return;
      modalRef.current.style.left = `${startLeft + (moveEvent.clientX - startX)}px`;
      modalRef.current.style.top = `${startTop + (moveEvent.clientY - startY)}px`;
    };

    const onMouseUp = (moveEvent: MouseEvent) => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);

      if (modalRef.current) {
        setPosition({
          left: parseFloat(modalRef.current.style.left),
          top: parseFloat(modalRef.current.style.top)
        });
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const openPrompt = () => {
    if (!offer) return;
    const cardWidth = Math.min(384, window.innerWidth - 24);
    const estimatedHeight = 250;
    setPosition({
      left: Math.min(Math.max(offer.left, cardWidth / 2 + 12), window.innerWidth - cardWidth / 2 - 12),
      top: offer.top + estimatedHeight + 12 > window.innerHeight ? Math.max(12, offer.top - estimatedHeight - 40) : offer.top,
    });
    setOffer(null);
  };

  const submitFollowUp = () => {
    if (!selectedText || !question.trim()) return;

    if (answerRef.current && selectedRangeRef.current) {
      leavePlace({ content, passage: selectedText, top: distanceDown(answerRef.current, selectedRangeRef.current.getBoundingClientRect()) });
    }
    onFollowUp?.(selectedText, question.trim(), `${title}\n\n${content}`.slice(0, 20000));
    closePrompt();
  };

  return (
    <>
      <div
        ref={answerRef}
        className="cursor-text select-text"
      >
        {header}
        {answer}
      </div>

      {/* Outside the answer, so its reveal animation can't clip them */}
      {offer && onFollowUp && createPortal(
        <button
          type="button"
          // Pressing it must not clear the highlight it is about
          onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
          onMouseDown={(event) => event.preventDefault()}
          onClick={openPrompt}
          className="fixed z-50 inline-flex h-9 -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-foreground px-3.5 text-sm font-semibold text-background shadow-[0_6px_20px_rgb(0,0,0,0.22)] transition-transform duration-150 ease-out animate-in fade-in zoom-in-95 active:scale-95"
          style={{ left: offer.left, top: offer.top }}
        >
          <MessageSquareText className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Ask about this
        </button>,
        document.body,
      )}

      {position && createPortal(
        <div
          ref={modalRef}
          role="dialog"
          aria-label="Ask about selected text"
          className="fixed z-50 w-[calc(100vw-1.5rem)] max-w-sm -translate-x-1/2 rounded-2xl border border-border/80 bg-card p-3.5 shadow-[0_16px_50px_rgba(0,0,0,0.14)] dark:shadow-[0_16px_50px_rgba(0,0,0,0.5)] animate-in fade-in zoom-in-95 duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] cursor-move select-none"
          style={{ left: position.left, top: position.top }}
          onMouseDown={handleModalDragStart}
        >
          <div className="mb-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <MessageSquareText className="h-4 w-4 text-primary" />
              Ask about this
            </div>
            <button
              type="button"
              onClick={closePrompt}
              className="rounded-md p-1 text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-muted hover:text-foreground active:scale-90"
              aria-label="Close follow-up prompt"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <blockquote className="mb-2 line-clamp-3 rounded-md bg-muted/60 px-3 py-2 font-serif text-sm italic leading-relaxed text-muted-foreground">
            {selectedText}
          </blockquote>
          {wasTrimmed && (
            <p className="mb-2 text-xs text-muted-foreground">Only the first 3,000 characters will be included.</p>
          )}
          <div className="flex items-end gap-2">
            <Textarea
              autoFocus
              value={question}
              onChange={(event) => setQuestion(event.target.value.slice(0, 1000))}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  submitFollowUp();
                }
              }}
              placeholder="Can you elaborate further?"
              rows={2}
              className="min-h-[68px] resize-none text-sm"
            />
            <Button
              type="button"
              size="icon"
              className="h-10 w-10 shrink-0 rounded-xl"
              disabled={!question.trim()}
              onClick={submitFollowUp}
              aria-label="Open follow-up explanation"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Press Enter to open the answer beside this.</p>
        </div>,
        document.body,
      )}
    </>
  );
}

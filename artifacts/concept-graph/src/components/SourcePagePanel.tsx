import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { LectureSource, PageReference } from '@workspace/api-client-react';
import { locateQuote } from '@workspace/study-core';
import { PdfPageView } from './PdfPageView';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

interface OpenPage {
  source: LectureSource;
  pageNumber: number;
  excerpt: string;
  /** Nobody asked for it, so it must not take the keyboard away */
  isOpening?: boolean;
}

const OPENING_CLOSED_KEY = 'study-notebook-opening-page-closed';

interface SourcePageContextValue {
  canOpen: (ref: PageReference) => boolean;
  openPage: (ref: PageReference) => void;
}

const SourcePageContext = createContext<SourcePageContextValue>({ canOpen: () => false, openPage: () => {} });

export const useSourcePage = () => useContext(SourcePageContext);

const iconButton =
  'flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/5 hover:text-foreground active:scale-90 disabled:pointer-events-none disabled:opacity-35';

/** Lets any citation open its lecture page beside the answer, so a claim can be checked without losing your place. */
export function SourcePageProvider({ notebookId, sources, openingPage, children }: {
  notebookId?: string;
  sources: LectureSource[];
  /** Already open when the notebook appears, where there is room beside the answer, until someone closes it */
  openingPage?: PageReference;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState<OpenPage | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  // The page belongs to the notebook it was opened from
  useEffect(() => {
    const source = openingPage && sources.find(({ id }) => id === openingPage.sourceId);
    const hasRoom = window.matchMedia('(min-width: 1400px)').matches;
    const show = source && hasRoom && !localStorage.getItem(OPENING_CLOSED_KEY);
    setOpen(show ? { source, pageNumber: openingPage.pageNumber, excerpt: openingPage.excerpt, isOpening: true } : null);
  }, [notebookId]);

  const value = useMemo<SourcePageContextValue>(() => {
    const find = (ref: PageReference) => sources.find((source) => source.id === ref.sourceId);
    return {
      canOpen: (ref) => !!find(ref)?.pages.some((page) => page.pageNumber === ref.pageNumber),
      openPage: (ref) => {
        const source = find(ref);
        if (!source) return;
        openerRef.current = document.activeElement as HTMLElement | null;
        setOpen({ source, pageNumber: ref.pageNumber, excerpt: ref.excerpt });
      },
    };
  }, [sources]);

  const isOpening = !!open?.isOpening;
  const close = useCallback(() => {
    if (isOpening) localStorage.setItem(OPENING_CLOSED_KEY, '1');
    setOpen(null);
    openerRef.current?.focus();
  }, [isOpening]);

  return (
    <SourcePageContext.Provider value={value}>
      {children}
      {open && (
        <SourcePagePanel
          {...open}
          onTurn={(pageNumber) => setOpen((current) => current && { ...current, pageNumber })}
          onClose={close}
        />
      )}
    </SourcePageContext.Provider>
  );
}

interface SourcePagePanelProps extends OpenPage {
  onTurn: (pageNumber: number) => void;
  onClose: () => void;
}

function SourcePagePanel({ source, pageNumber, excerpt, isOpening, onTurn, onClose }: SourcePagePanelProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const markRef = useRef<HTMLElement>(null);
  const index = source.pages.findIndex((page) => page.pageNumber === pageNumber);
  const text = source.pages[index]?.text ?? '';
  const quote = useMemo(() => locateQuote(text, excerpt), [text, excerpt]);

  useEffect(() => {
    if (!isOpening) closeRef.current?.focus();
    // Wide screens make room for the panel, so it never covers the answer (index.css)
    document.documentElement.dataset.sourcePage = 'open';
    return () => { delete document.documentElement.dataset.sourcePage; };
  }, []);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would call as a cleanup
    markRef.current?.scrollIntoView({ block: 'center' });
  }, [source.id, pageNumber, excerpt]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const asText = text ? (
    <p className="whitespace-pre-line break-words font-serif text-base leading-[1.75] text-foreground/90">
      {quote ? (
        <>
          {text.slice(0, quote.start)}
          <mark ref={markRef} className="rounded-sm bg-primary/20 px-0.5 text-foreground">{text.slice(quote.start, quote.end)}</mark>
          {text.slice(quote.end)}
        </>
      ) : text}
    </p>
  ) : (
    <p className="text-sm text-muted-foreground">No text could be read from this page.</p>
  );

  return (
    <aside
      role="dialog"
      aria-label={`${source.name}, page ${pageNumber}`}
      className="fixed inset-x-0 bottom-0 z-50 flex h-[62dvh] flex-col rounded-t-2xl border border-border bg-card shadow-[0_-12px_40px_rgb(0,0,0,0.16)] animate-in slide-in-from-bottom-8 fade-in duration-200 ease-out md:inset-y-3 md:left-auto md:right-3 md:h-auto md:w-[30rem] md:rounded-2xl md:shadow-[0_16px_50px_rgb(0,0,0,0.18)] md:slide-in-from-bottom-0 md:slide-in-from-right-8"
    >
      <header className="flex items-center gap-1 border-b border-border/60 py-2 pl-5 pr-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground" title={source.name}>{source.name}</p>
          <p className="text-xs tabular-nums text-muted-foreground">Page {pageNumber} of {source.pageCount}</p>
        </div>
        <button type="button" className={iconButton} aria-label="Previous page" disabled={index <= 0} onClick={() => onTurn(source.pages[index - 1].pageNumber)}>
          <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <button type="button" className={iconButton} aria-label="Next page" disabled={index === -1 || index >= source.pages.length - 1} onClick={() => onTurn(source.pages[index + 1].pageNumber)}>
          <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <button ref={closeRef} type="button" className={iconButton} aria-label="Close page" onClick={onClose}>
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {source.type === 'image' && source.base64Data ? (
          <img src={source.base64Data} alt={source.name} className="w-full rounded-lg border border-border/60" />
        ) : source.type === 'pdf' ? (
          <PdfPageView source={source} pageNumber={pageNumber} excerpt={excerpt}>{asText}</PdfPageView>
        ) : asText}
      </div>
    </aside>
  );
}

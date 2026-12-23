import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Word {
  anchor: HTMLElement;
  term: string;
  definition?: string;
  onGoDeeper: () => void;
}

const WordMeaningContext = createContext<(word: Word) => void>((word) => word.onGoDeeper());

/** Shows what a word means in one sentence, or opens its page at once when there is no sentence for it yet. */
export const useWordMeaning = () => useContext(WordMeaningContext);

const CARD_WIDTH = 320;
const ROOM_BELOW = 200;

export function WordMeaningProvider({ meaningOf, children }: { meaningOf: (term: string) => string | undefined; children: React.ReactNode }) {
  const [word, setWord] = useState<Word | null>(null);
  const wordRef = useRef(word);
  wordRef.current = word;
  const meaningOfRef = useRef(meaningOf);
  meaningOfRef.current = meaningOf;

  const show = useCallback((next: Word) => {
    const definition = next.definition || meaningOfRef.current(next.term);
    const isSecondClick = wordRef.current?.anchor === next.anchor;
    if (!definition || isSecondClick) {
      setWord(null);
      next.onGoDeeper();
      return;
    }
    setWord({ ...next, definition });
  }, []);

  return (
    <WordMeaningContext.Provider value={show}>
      {children}
      {word && <WordCard key={word.term} word={word} onClose={() => setWord(null)} />}
    </WordMeaningContext.Provider>
  );
}

/** Under the word, or above it when there is no room */
function besideWord(anchor: HTMLElement): React.CSSProperties {
  const rect = anchor.getBoundingClientRect();
  const width = Math.min(CARD_WIDTH, window.innerWidth - 24);
  const left = Math.min(Math.max(rect.left - 16, 12), window.innerWidth - width - 12);
  return window.innerHeight - rect.bottom > ROOM_BELOW
    ? { width, left, top: rect.bottom + 8 }
    : { width, left, bottom: window.innerHeight - rect.top + 8 };
}

function WordCard({ word, onClose }: { word: Word; onClose: () => void }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [style, setStyle] = useState(() => besideWord(word.anchor));

  useEffect(() => {
    buttonRef.current?.focus({ preventScroll: true });
    const close = () => onCloseRef.current();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!cardRef.current?.contains(target) && !word.anchor.contains(target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      close();
      word.anchor.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', onPointerDown);
    // A page can still be gliding when a word is clicked, so the card moves with it until the word is out of sight
    const onScroll = () => {
      const { top, bottom } = word.anchor.getBoundingClientRect();
      if (!word.anchor.isConnected || bottom < 0 || top > window.innerHeight) close();
      else setStyle(besideWord(word.anchor));
    };
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', close);
    };
  }, [word]);

  return createPortal(
    <div
      ref={cardRef}
      role="dialog"
      aria-label={`What ${word.term} means`}
      aria-describedby="word-meaning"
      style={style}
      className="fixed z-50 rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-[0_12px_40px_rgb(0,0,0,0.16)] animate-in fade-in zoom-in-95 duration-150 ease-out"
    >
      <p className="font-serif text-lg font-semibold first-letter:uppercase">{word.term}</p>
      <p id="word-meaning" className="mt-1 text-[0.9375rem] leading-relaxed text-foreground/85">{word.definition}</p>
      <Button
        ref={buttonRef}
        size="sm"
        className="mt-3 gap-1.5 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:px-5"
        onClick={() => {
          onClose();
          word.onGoDeeper();
        }}
      >
        Go deeper
        <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
      </Button>
    </div>,
    document.body,
  );
}

import { ExternalLink } from 'lucide-react';
import type { FollowUpTab } from '@/lib/db';
import { cn } from '@/lib/utils';
import { PenWriter } from './PenWriter';
import { SelectableAnswer } from './SelectableAnswer';

interface ReaderFollowUpProps {
  followUp: FollowUpTab;
  isHighlighted: boolean;
  onOpenTab: () => void;
  onTermClick: (term: string, contextSnippet: string) => void;
  onFollowUp: (selectedText: string, question: string, answerContext: string) => void;
}

/** A follow-up in the reader: the passage it was about, the question, and the answer. */
export function ReaderFollowUp({ followUp, isHighlighted, onOpenTab, onTermClick, onFollowUp }: ReaderFollowUpProps) {
  const { id, explanation, question, selectedText } = followUp;
  return (
    <aside
      id={`notebook-followup-${id}`}
      className={cn('scroll-mt-6 rounded-2xl border bg-card px-5 py-6 transition-colors duration-200 ease-out md:px-10 md:py-8', isHighlighted ? 'border-primary' : 'border-border/60')}
    >
      <div className="mb-4 flex items-center justify-between gap-4">
        <h3 className="font-serif text-2xl font-semibold tracking-[-0.01em] text-foreground">{explanation?.title || question}</h3>
        <button
          type="button"
          onClick={onOpenTab}
          title="Open in its own tab"
          className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground print:hidden"
        >
          <span>Open tab</span>
          <ExternalLink className="h-3 w-3" />
        </button>
      </div>
      <figure className="mb-6 rounded-xl bg-muted/50 px-4 py-3.5">
        <blockquote className="mb-2 line-clamp-3 font-serif text-sm italic leading-relaxed text-foreground/80">“{selectedText}”</blockquote>
        <p className="border-t border-border/60 pt-2 text-xs font-medium text-foreground">Q: {question}</p>
      </figure>
      {explanation ? (
        <SelectableAnswer title={explanation.title} content={explanation.answerMarkdown} terms={explanation.terms} onTermClick={onTermClick} onFollowUp={onFollowUp} />
      ) : (
        <div className="flex items-center gap-3 py-4 text-sm text-muted-foreground">
          <PenWriter variant="line" className="shrink-0" />
          <span>Answering your follow-up…</span>
        </div>
      )}
    </aside>
  );
}

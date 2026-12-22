import { conceptsOn, suggestNext, type ConceptMap } from '@workspace/study-core';
import { ArrowRight } from 'lucide-react';

interface AnswerPathProps {
  map: ConceptMap;
  answerId: string;
  onOpenConcept: (term: string, contextSnippet: string) => void;
  onShowMap: () => void;
}

const LINK = 'font-semibold text-accent-foreground underline-offset-4 hover:underline';

/** One line above an answer: how much of it the reader knows, and where to start. */
export function AnswerPath({ map, answerId, onOpenConcept, onShowMap }: AnswerPathProps) {
  const concepts = conceptsOn(map, answerId);
  if (concepts.length < 2) return null;
  const known = concepts.filter((concept) => concept.check === 'known').length;
  const next = suggestNext(concepts);

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-accent/60 px-4 py-2.5 font-sans text-sm text-foreground" data-testid="answer-path">
      <p>
        {known === 0 ? `Builds on ${concepts.length} concepts.` : `You know ${known} of ${concepts.length} concepts here.`}{' '}
        {next && (
          <button type="button" onClick={() => onOpenConcept(next.label, next.definition ?? '')} className={LINK}>
            {next.check === 'review' ? 'Go over' : known === 0 && !next.opened ? 'Start with' : 'Next:'} {next.label}
            <ArrowRight className="ml-1 inline h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </p>
      <button type="button" onClick={onShowMap} className={LINK}>
        See the map
      </button>
    </div>
  );
}

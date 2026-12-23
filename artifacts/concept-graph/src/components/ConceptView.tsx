import React, { useEffect, useRef } from 'react';
import type { LectureSource, StudyModel } from '@workspace/api-client-react';
import { ConceptTab } from '@/lib/db';
import { SelectableAnswer } from './SelectableAnswer';
import { DEMO_WAIT_MS, getDemoConcept } from '@/lib/demo';
import { Button } from '@/components/ui/button';
import { CheckYourself } from './CheckYourself';
import { SourcesCited } from './SourcesCited';
import { Reveal } from './Reveal';
import { PenWriter } from './PenWriter';
import { FailureActions, failureMessage } from './FailureActions';
import { useConceptAnswer } from '@/hooks/use-study-answer';

interface ConceptViewProps {
  tab: ConceptTab;
  sources: LectureSource[];
  model: StudyModel;
  onUpdateTab: (updates: Partial<ConceptTab>) => void;
  onTermClick: (term: string, contextSnippet: string) => void;
  onFollowUp: (selectedText: string, question: string, answerContext: string) => void;
  onShowMap: () => void;
}

export const ConceptView = React.memo(function ConceptView({ tab, sources, model, onUpdateTab, onTermClick, onFollowUp, onShowMap }: ConceptViewProps) {
  const answer = useConceptAnswer();
  const initRef = useRef(false);
  const waitTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onUpdateTabRef = useRef(onUpdateTab);
  onUpdateTabRef.current = onUpdateTab;

  // Closing the tab during the wait must not leave the timer to fill in a tab that is gone
  useEffect(() => () => clearTimeout(waitTimerRef.current), []);

  const requestExplanation = () => {
    void answer.start({
      term: tab.term,
      context: tab.contextSnippet,
      model,
      sources
    }, {
      success: (data) => onUpdateTabRef.current({ explanation: data }),
    });
  };

  useEffect(() => {
    if (!tab.explanation && !initRef.current) {
      initRef.current = true;
      const demoExplanation = getDemoConcept(sources, tab.term);
      if (demoExplanation) {
        // A demo tab only arrives blank when it is the one meant to wait, so the pen has time to be seen
        waitTimerRef.current = setTimeout(() => onUpdateTabRef.current({ explanation: demoExplanation }), DEMO_WAIT_MS);
        return;
      }
      requestExplanation();
    }
  }, [tab, sources]);

  if (tab.explanation) {
    return (
      <div id={`scroll-${tab.id}`} data-page-scroll className="flex-1 min-h-0 overflow-y-auto p-4 @2xl:p-8 bg-background">
        <div className="max-w-[46rem] mx-auto space-y-6 pb-20">
          <article className="rounded-2xl border border-border/60 bg-card px-5 py-6 @lg:px-8 @2xl:px-12 @2xl:py-10">
            <Reveal once={tab.id}>
            <SelectableAnswer
              title={tab.explanation.title}
              header={
                <h2 className="mb-6 border-b border-border/50 pb-4 font-serif text-3xl font-semibold tracking-[-0.01em] text-foreground @2xl:text-4xl">
                  {tab.explanation.title}
                </h2>
              }
              content={tab.explanation.answerMarkdown}
              terms={tab.explanation.terms}
              prerequisiteTerms={tab.explanation.prerequisiteTerms}
              onTermClick={onTermClick}
              onFollowUp={onFollowUp}
            />
            <SourcesCited refs={tab.explanation.sourceRefs} />
            </Reveal>
          </article>
          <CheckYourself tab={tab} sources={sources} model={model} onUpdateTab={onUpdateTab} onShowMap={onShowMap} />
        </div>
      </div>
    );
  }

  if (answer.isError) {
    return (
      <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
        <h2 className="mb-2 font-serif text-2xl font-semibold text-foreground">“{tab.term}” didn’t load</h2>
        <p className="mb-6 max-w-sm text-muted-foreground">
          {failureMessage(answer.failure)}
        </p>
        <FailureActions failure={answer.failure} onRetry={requestExplanation} />
      </div>
    );
  }

  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
      <PenWriter variant="notebook" className="mb-6" />
      <h2 className="mb-2 font-serif text-2xl font-semibold text-foreground">Explaining “{tab.term}”</h2>
      <p className="text-muted-foreground">
        {getDemoConcept(sources, tab.term)
          ? 'This one was written for the demo.'
          : sources.length > 0
          ? 'Writing a beginner-friendly page from your materials…'
          : 'Writing a beginner-friendly explanation…'}
      </p>
    </div>
  );
}, (prev, next) => prev.tab === next.tab && prev.sources === next.sources && prev.model === next.model);



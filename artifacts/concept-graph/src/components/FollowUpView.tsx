import React, { useEffect, useRef } from 'react';
import type { LectureSource, StudyModel } from '@workspace/api-client-react';
import { FollowUpTab } from '@/lib/db';
import { SelectableAnswer } from './SelectableAnswer';
import { Button } from '@/components/ui/button';
import { SourcesCited } from './SourcesCited';
import { Reveal } from './Reveal';
import { PenWriter } from './PenWriter';
import { FailureActions, failureMessage } from './FailureActions';
import { useFollowUpAnswer } from '@/hooks/use-study-answer';

interface FollowUpViewProps {
  tab: FollowUpTab;
  sources: LectureSource[];
  model: StudyModel;
  onUpdateTab: (updates: Partial<FollowUpTab>) => void;
  onTermClick: (term: string, contextSnippet: string) => void;
  onFollowUp: (selectedText: string, question: string, answerContext: string) => void;
}

export const FollowUpView = React.memo(function FollowUpView({ tab, sources, model, onUpdateTab, onTermClick, onFollowUp }: FollowUpViewProps) {
  const answer = useFollowUpAnswer();
  const initRef = useRef(false);
  const onUpdateTabRef = useRef(onUpdateTab);
  onUpdateTabRef.current = onUpdateTab;


  const requestExplanation = () => {
    void answer.start({
      selectedText: tab.selectedText,
      question: tab.question,
      answerContext: tab.answerContext,
      model,
      sources
    }, {
      success: (data) => onUpdateTabRef.current({ explanation: data }),
    });
  };

  useEffect(() => {
    if (!tab.explanation && !initRef.current) {
      initRef.current = true;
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
                <>
                  <h2 className="mb-6 border-b border-border/50 pb-4 font-serif text-3xl font-semibold tracking-[-0.01em] text-foreground @2xl:text-4xl">
                    {tab.explanation.title}
                  </h2>

                  <figure className="mb-8 rounded-xl bg-muted/50 px-5 py-4">
                    <figcaption className="mb-1.5 text-sm font-semibold text-muted-foreground">Selected Passage</figcaption>
                    <blockquote className="mb-3 line-clamp-3 font-serif text-base italic leading-relaxed text-foreground/80">“{tab.selectedText}”</blockquote>
                    <p className="border-t border-border/60 pt-3 text-sm font-semibold text-foreground">Q: {tab.question}</p>
                  </figure>
                </>
              }
              content={tab.explanation.answerMarkdown}
              terms={tab.explanation.terms}
              onTermClick={onTermClick}
              onFollowUp={onFollowUp}
            />

            <SourcesCited refs={tab.explanation.sourceRefs} />
            </Reveal>
          </article>
        </div>
      </div>
    );
  }

  if (answer.isError) {
    return (
      <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
        <h2 className="mb-2 font-serif text-2xl font-semibold text-foreground">This follow-up didn’t load</h2>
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
      <h2 className="mb-2 font-serif text-2xl font-semibold text-foreground">Answering your follow-up</h2>
      <p className="max-w-sm text-muted-foreground">“{tab.question}”</p>
    </div>
  );
}, (prev, next) => prev.tab === next.tab && prev.sources === next.sources && prev.model === next.model);



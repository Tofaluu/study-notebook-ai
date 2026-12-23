import { useState } from 'react';
import type { LectureSource, StudyModel } from '@workspace/api-client-react';
import { checkResult } from '@workspace/study-core';
import { ArrowRight, Check, X } from 'lucide-react';
import type { ConceptTab } from '@/lib/db';
import { getDemoQuiz } from '@/lib/demo-quizzes';
import { useConceptQuiz } from '@/hooks/use-study-answer';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SourceLink } from './SourcesCited';
import { FailureActions, failureMessage } from './FailureActions';

interface CheckYourselfProps {
  tab: ConceptTab;
  sources: LectureSource[];
  model: StudyModel;
  onUpdateTab: (updates: Partial<ConceptTab>) => void;
  onShowMap: () => void;
}

const compact = '[&_.study-prose]:text-inherit [&_p]:!m-0 [&_p]:!text-base [&_p]:!leading-snug [&_p]:!text-inherit';

/** A few questions at the end of a concept page. The result shows on the concept map. */
export function CheckYourself({ tab, sources, model, onUpdateTab, onShowMap }: CheckYourselfProps) {
  const request = useConceptQuiz();
  const { quiz, explanation } = tab;
  const firstOpen = quiz ? quiz.questions.findIndex((_, i) => quiz.picks[i] == null) : -1;
  const [index, setIndex] = useState(firstOpen === -1 ? (quiz?.questions.length ?? 0) : firstOpen);

  const begin = () => {
    const show = (questions: NonNullable<typeof quiz>['questions']) => {
      onUpdateTab({ quiz: { questions, picks: questions.map(() => null) } });
      setIndex(0);
    };
    const ready = quiz?.questions ?? getDemoQuiz(sources, tab.term);
    if (ready) return show(ready);
    void request.start(
      { term: tab.term, answerMarkdown: explanation!.answerMarkdown, model, sources },
      { success: (data) => show(data.questions) },
    );
  };

  if (!quiz) {
    return (
      <section aria-label="Check yourself" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/60 bg-card px-5 py-5 md:px-12">
        {request.isError ? (
          <>
            <p role="alert" className="text-sm text-muted-foreground">{failureMessage(request.failure)}</p>
            <FailureActions failure={request.failure} onRetry={begin} />
          </>
        ) : (
          <>
            <div>
              <h3 className="font-serif text-xl font-semibold text-foreground">Check yourself</h3>
              <p className="text-sm text-muted-foreground">Three quick questions on this page.</p>
            </div>
            <Button onClick={begin} disabled={request.isPending}>{request.isPending ? 'Writing questions…' : 'Start'}</Button>
          </>
        )}
      </section>
    );
  }

  const total = quiz.questions.length;
  const question = quiz.questions[index];

  if (!question) {
    const right = quiz.questions.filter((item, i) => quiz.picks[i] === item.answerIndex).length;
    const known = checkResult(quiz) === 'known';
    return (
      <section aria-label="Check yourself" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/60 bg-card px-5 py-5 md:px-12">
        <div role="status">
          <h3 className="font-serif text-xl font-semibold tabular-nums text-foreground">{right} of {total} right</h3>
          <p className="text-sm text-muted-foreground">{known ? 'Marked as known on your map.' : 'Marked for review on your map.'}</p>
        </div>
        <div className="flex gap-2">
          <Button variant={known ? 'ghost' : 'default'} onClick={begin}>Try again</Button>
          <Button variant={known ? 'default' : 'outline'} onClick={onShowMap}>See the map</Button>
        </div>
      </section>
    );
  }

  const pick = quiz.picks[index];
  const answered = pick != null;
  const choose = (option: number) => onUpdateTab({ quiz: { ...quiz, picks: quiz.picks.map((old, i) => (i === index ? option : old)) } });

  return (
    <section aria-label="Check yourself" className="rounded-2xl border border-border/60 bg-card px-5 py-6 @lg:px-8 @2xl:px-12 @2xl:py-8">
      <p className="mb-2 text-sm font-semibold tabular-nums text-muted-foreground">{index + 1} of {total}</p>
      <div className={cn('mb-5 font-serif font-semibold text-foreground [&_p]:!text-xl', compact)}>
        <MarkdownRenderer content={question.question} />
      </div>
      <ul className="space-y-2">
        {question.options.map((option, i) => {
          const isRight = answered && i === question.answerIndex;
          const isWrong = answered && i === pick && !isRight;
          return (
            <li key={i}>
              <button
                type="button"
                disabled={answered}
                onClick={() => choose(i)}
                className={cn(
                  'flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-border px-4 py-2.5 text-left text-foreground transition-[background-color,border-color,opacity] duration-150 ease-out enabled:hover:border-primary/60 enabled:hover:bg-primary/5',
                  isRight && 'border-primary bg-primary/10',
                  isWrong && 'border-destructive/60 bg-destructive/10',
                  answered && !isRight && !isWrong && 'opacity-50',
                )}
              >
                <span className={cn('min-w-0', compact)}><MarkdownRenderer content={option} /></span>
                {isRight && <Check className="h-5 w-5 shrink-0 text-accent-foreground" aria-label="Right answer" />}
                {isWrong && <X className="h-5 w-5 shrink-0 text-destructive" aria-label="Your answer" />}
              </button>
            </li>
          );
        })}
      </ul>
      <div role="status">
        {answered && (
          <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0 flex-1 basis-72">
              <p className="mb-1 font-semibold text-foreground">{pick === question.answerIndex ? 'Right.' : 'Not quite.'}</p>
              <div className={cn('text-muted-foreground', compact)}><MarkdownRenderer content={question.explanation} /></div>
              {question.sourceRefs[0] && <SourceLink source={question.sourceRefs[0]} />}
            </div>
            <Button onClick={() => setIndex(index + 1)} className="gap-1.5">
              {index + 1 === total ? 'See result' : 'Next'} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

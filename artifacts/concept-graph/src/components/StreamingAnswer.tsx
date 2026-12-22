import React from 'react';
import { trimUnfinishedMarkdown } from '@workspace/study-core';
import type { PartialAnswer, StudyFailure } from '@/hooks/use-study-stream';
import { Button } from '@/components/ui/button';
import { MarkdownRenderer } from './MarkdownRenderer';
import { PenWriter } from './PenWriter';

/** An answer while it is being written. Terms are linked once the whole answer has arrived and been checked. */
export function StreamingAnswer({ partial, children }: { partial: PartialAnswer; children?: React.ReactNode }) {
  return (
    <article aria-busy="true" className="w-full rounded-2xl border border-border/60 bg-card px-5 py-6 md:px-12 md:py-10">
      <h2 className="mb-6 border-b border-border/50 pb-4 font-serif text-3xl font-semibold tracking-[-0.01em] text-foreground md:text-4xl">
        {partial.title}
      </h2>
      {children}
      <MarkdownRenderer content={trimUnfinishedMarkdown(partial.answerMarkdown)} />
      <PenWriter variant="line" className="text-muted-foreground" />
    </article>
  );
}

const openSettings = () => window.dispatchEvent(new CustomEvent('open-settings', { detail: { tab: 'api' } }));
const openSignUp = () => window.dispatchEvent(new CustomEvent('open-auth', { detail: { mode: 'signup' } }));

/** What to do about a failed question: get access when that is what's missing, otherwise try again. */
export function FailureActions({ failure, onRetry, children }: { failure: StudyFailure | null; onRetry: () => void; children?: React.ReactNode }) {
  const needsKey = failure?.code === 'missing_key' || failure?.code === 'invalid_key';
  return (
    <div className="flex flex-wrap gap-2">
      {failure?.code === 'missing_key' && <Button size="sm" onClick={openSignUp}>Sign up free</Button>}
      {needsKey && <Button size="sm" variant="outline" onClick={openSettings}>{failure?.code === 'missing_key' ? 'Add an API key' : 'Check API key'}</Button>}
      <Button size="sm" variant={needsKey ? 'ghost' : 'outline'} onClick={onRetry}>Try again</Button>
      {children}
    </div>
  );
}

export function failureMessage(failure: StudyFailure | null): string {
  if (failure?.code === 'missing_key') return 'Sign up for 15 free questions, or use your own API key.';
  return failure?.message ?? '';
}

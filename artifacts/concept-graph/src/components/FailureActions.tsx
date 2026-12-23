import React from 'react';
import type { StudyFailure } from '@/hooks/use-study-answer';
import { Button } from '@/components/ui/button';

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

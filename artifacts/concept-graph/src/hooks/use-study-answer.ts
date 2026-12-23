import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  customFetch,
  getExplainSelectedPassageUrl,
  getExplainStudyTopicUrl,
  getExplainTechnicalConceptUrl,
  getQuizConceptUrl,
  type ConceptQuiz,
  type ConceptQuizInput,
  type SelectedPassageExplanation,
  type SelectedPassageInput,
  type StudyExplanation,
  type StudyExplanationInput,
  type TechnicalConceptExplanation,
  type TechnicalConceptInput,
} from '@workspace/api-client-react';

export interface StudyFailure {
  message: string;
  code?: string;
}

type Status = 'idle' | 'pending' | 'error';

function toFailure(error: unknown): StudyFailure {
  const offline = 'The server didn’t respond. Check your connection and try again.';
  if (error instanceof ApiError) {
    const data = error.data as { error?: unknown; code?: unknown } | null;
    return {
      message: typeof data?.error === 'string' ? data.error : offline,
      code: typeof data?.code === 'string' ? data.code : undefined,
    };
  }
  return { message: offline };
}

function useStudyRequest<TInput, TResult>(url: string) {
  const [status, setStatus] = useState<Status>('idle');
  const [failure, setFailure] = useState<StudyFailure | null>(null);
  const requestRef = useRef<AbortController | null>(null);

  /** Stops the request itself, so the model stops writing too */
  const stop = useCallback(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    setStatus('idle');
    setFailure(null);
  }, []);

  useEffect(() => () => requestRef.current?.abort(), []);

  const start = useCallback(
    async (input: TInput, on: { success: (result: TResult) => void; failure?: (failure: StudyFailure) => void }) => {
      requestRef.current?.abort();
      const request = new AbortController();
      requestRef.current = request;
      setStatus('pending');
      setFailure(null);

      try {
        const result = await customFetch<TResult>(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
          signal: request.signal,
        });
        if (request.signal.aborted) return;
        window.dispatchEvent(new CustomEvent('billing-updated'));
        on.success(result);
        setStatus('idle');
      } catch (error) {
        if (request.signal.aborted) return;
        const reason = toFailure(error);
        // The plan ran out since it was last checked, so what they can use has changed
        if (reason.code === 'pro_backup' || reason.code === 'quota_exceeded') window.dispatchEvent(new CustomEvent('billing-updated'));
        setFailure(reason);
        setStatus('error');
        on.failure?.(reason);
      }
    },
    [url],
  );

  return { start, stop, failure, isPending: status === 'pending', isError: status === 'error' };
}

export const useStudyAnswer = () => useStudyRequest<StudyExplanationInput, StudyExplanation>(getExplainStudyTopicUrl());
export const useConceptAnswer = () =>
  useStudyRequest<TechnicalConceptInput, TechnicalConceptExplanation>(getExplainTechnicalConceptUrl());
export const useFollowUpAnswer = () =>
  useStudyRequest<SelectedPassageInput, SelectedPassageExplanation>(getExplainSelectedPassageUrl());
export const useConceptQuiz = () => useStudyRequest<ConceptQuizInput, ConceptQuiz>(getQuizConceptUrl());

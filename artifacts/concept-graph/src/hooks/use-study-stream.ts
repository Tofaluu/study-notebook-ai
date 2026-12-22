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
import { readLines, type StudyStreamEvent } from '@workspace/study-core';

export interface PartialAnswer {
  title: string;
  answerMarkdown: string;
}

export interface StudyFailure {
  message: string;
  code?: string;
}

type Status = 'idle' | 'pending' | 'error';

// Rendering maths on every token would stutter; this is about as fast as text can be followed anyway
const PAINT_EVERY_MS = 60;

function toFailure(error: unknown): StudyFailure {
  const offline = 'The server didn’t respond. Check your connection and try again.';
  if (error instanceof ApiError) {
    const data = error.data as { error?: unknown; code?: unknown } | null;
    return {
      message: typeof data?.error === 'string' ? data.error : offline,
      code: typeof data?.code === 'string' ? data.code : undefined,
    };
  }
  if (error instanceof StreamFailure) return { message: error.message, code: error.code };
  return { message: offline };
}

class StreamFailure extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function* chunksOf(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  // Safari can't loop over a ReadableStream directly
  const reader = body.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) yield next.value;
}

function useStudyStream<TInput, TResult>(url: string) {
  const [status, setStatus] = useState<Status>('idle');
  const [partial, setPartial] = useState<PartialAnswer | null>(null);
  const [failure, setFailure] = useState<StudyFailure | null>(null);
  const requestRef = useRef<AbortController | null>(null);

  /** Stops the request itself, so the model stops writing too */
  const stop = useCallback(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    setStatus('idle');
    setPartial(null);
    setFailure(null);
  }, []);

  useEffect(() => () => requestRef.current?.abort(), []);

  const start = useCallback(
    async (input: TInput, on: { success: (result: TResult) => void; failure?: (failure: StudyFailure) => void }) => {
      requestRef.current?.abort();
      const request = new AbortController();
      requestRef.current = request;
      setStatus('pending');
      setPartial(null);
      setFailure(null);

      try {
        const response = await customFetch<Response>(url, {
          method: 'POST',
          responseType: 'response',
          headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson, application/json' },
          body: JSON.stringify(input),
          signal: request.signal,
        });

        let result: TResult | undefined;
        if (response.headers.get('content-type')?.includes('ndjson') && response.body) {
          const answer: PartialAnswer = { title: '', answerMarkdown: '' };
          let paintedAt = 0;
          for await (const line of readLines(chunksOf(response.body))) {
            if (!line) continue;
            const event = JSON.parse(line) as StudyStreamEvent<TResult>;
            if (event.type === 'error') throw new StreamFailure(event.error, event.code);
            if (event.type === 'done') result = event.result;
            if (event.type === 'title') answer.title = event.title;
            if (event.type === 'text') answer.answerMarkdown += event.text;
            if (request.signal.aborted) return;
            if (performance.now() - paintedAt > PAINT_EVERY_MS) {
              paintedAt = performance.now();
              setPartial({ ...answer });
            }
          }
          if (!result) throw new StreamFailure('The connection dropped before the answer finished. Try again.');
        } else {
          result = (await response.json()) as TResult;
        }

        if (request.signal.aborted) return;
        window.dispatchEvent(new CustomEvent('billing-updated'));
        on.success(result);
        setStatus('idle');
        setPartial(null);
      } catch (error) {
        if (request.signal.aborted) return;
        const reason = toFailure(error);
        setPartial(null);
        setFailure(reason);
        setStatus('error');
        on.failure?.(reason);
      }
    },
    [url],
  );

  return { start, stop, partial, failure, isPending: status === 'pending', isError: status === 'error' };
}

export const useStudyAnswer = () => useStudyStream<StudyExplanationInput, StudyExplanation>(getExplainStudyTopicUrl());
export const useConceptAnswer = () =>
  useStudyStream<TechnicalConceptInput, TechnicalConceptExplanation>(getExplainTechnicalConceptUrl());
export const useFollowUpAnswer = () =>
  useStudyStream<SelectedPassageInput, SelectedPassageExplanation>(getExplainSelectedPassageUrl());
export const useConceptQuiz = () => useStudyStream<ConceptQuizInput, ConceptQuiz>(getQuizConceptUrl());

import { useState } from 'react';
import type { LectureSource } from '@workspace/api-client-react';
import type { Chat, HistoryItem } from '@/lib/db';
import { ACCEPTED_FILES, readFiles } from '@/lib/read-files';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { Reveal } from './Reveal';

const EXAMPLES = ['Why does 0.1 + 0.2 not equal 0.3?', 'How does TCP open a connection?', 'What is an eigenvector?'];
const SUMMARY_QUESTION = 'Summarize the key ideas in this material.';

interface WelcomeProps {
  chat: Chat;
  onPickExample: (question: string) => void;
  onAsk: (question: string) => void;
  onAddSources: (sources: LectureSource[]) => void;
  onOpenDemo: () => void;
}

/** What an empty notebook shows. */
export function Welcome({ chat, onPickExample, onAsk, onAddSources, onOpenDemo }: WelcomeProps) {
  const [isReading, setIsReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const hasSources = chat.sources.length > 0;

  const addFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setIsReading(true);
    const result = await readFiles(files);
    setIsReading(false);
    setProblem(result.problem);
    if (result.sources.length > 0) onAddSources(result.sources);
  };

  return (
    <div className="mx-auto flex min-h-[50vh] max-w-xl flex-col justify-center">
      <Reveal once={`welcome:${chat.id}`}>
        <h2 className="font-serif text-3xl font-semibold tracking-[-0.015em] text-foreground md:text-4xl">
          {chat.title === 'New Session' ? 'What do you want to understand?' : chat.title}
        </h2>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground md:text-lg">
          Ask about anything. Click any word you don’t know, and your place is kept.
        </p>

        {hasSources ? (
          <Button onClick={() => onAsk(SUMMARY_QUESTION)} className="mt-8">
            Summarize the key ideas
          </Button>
        ) : (
          <ul aria-label="Example questions" className="mt-8 flex flex-wrap gap-2">
            {EXAMPLES.map((question) => (
              <li key={question}>
                <button
                  type="button"
                  onClick={() => onPickExample(question)}
                  className="rounded-full border border-border bg-card px-4 py-2 text-left text-sm font-medium text-foreground transition-[transform,background-color,border-color] duration-150 ease-out hover:border-primary/50 hover:bg-accent/60 active:scale-[0.98] [@media(pointer:coarse)]:py-3"
                >
                  {question}
                </button>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-10 text-sm leading-relaxed text-muted-foreground">
          {hasSources ? 'Answers will point to the pages they come from.' : 'Working from a lecture?'}{' '}
          <label className={`font-semibold text-accent-foreground underline decoration-accent-foreground/40 underline-offset-4 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring ${isReading ? 'cursor-wait' : 'cursor-pointer hover:decoration-accent-foreground'}`}>
            {isReading ? 'Reading your file…' : hasSources ? 'Add another file' : 'Add a PDF or image'}
            <input
              type="file"
              className="sr-only"
              accept={ACCEPTED_FILES}
              multiple
              disabled={isReading}
              onChange={(e) => {
                void addFiles(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </label>
          {!hasSources && !isReading && ' and answers will point to its pages.'}
        </p>
        {problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
        <p className="mt-2 text-sm text-muted-foreground">
          New here?{' '}
          <button type="button" onClick={onOpenDemo} className="font-semibold text-accent-foreground underline decoration-accent-foreground/40 underline-offset-4 hover:decoration-accent-foreground">
            Explore the demo notebook
          </button>
        </p>
      </Reveal>
    </div>
  );
}

export function DemoBanner() {
  const { user } = useAuth();
  return (
    <div className="rounded-xl bg-accent/60 px-5 py-4 text-sm leading-relaxed text-foreground" data-testid="demo-banner">
      <p>
        <span className="font-semibold">Click any underlined word you don’t know.</span>{' '}
        Go as deep as you need, and your place here is kept. This demo’s answers are already written.{' '}
        {user ? (
          'Ask your own question below, or start a new notebook in the sidebar.'
        ) : (
          <>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-auth', { detail: { mode: 'signup' } }))}
              className="font-semibold text-accent-foreground underline decoration-accent-foreground/40 underline-offset-4 hover:decoration-accent-foreground"
            >
              Sign up for 15 free questions
            </button>{' '}
            or{' '}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-settings', { detail: { tab: 'api' } }))}
              className="font-semibold text-accent-foreground underline decoration-accent-foreground/40 underline-offset-4 hover:decoration-accent-foreground"
            >
              add an API key
            </button>{' '}
            to ask your own.
          </>
        )}
      </p>
    </div>
  );
}

export function QuestionBubble({ item, enters }: { item: HistoryItem; enters: boolean }) {
  const isLongMessage = item.content.length > 260 || item.content.split('\n').length > 4;
  const [isExpanded, setIsExpanded] = useState(false);
  return (
    <Reveal
      once={item.id}
      play={enters}
      effect="animate-in fade-in slide-in-from-bottom-1 duration-200 ease-out"
      className="max-w-[85%] rounded-2xl rounded-br-sm border border-border/70 bg-muted px-5 py-3.5 text-foreground md:max-w-[75%]"
    >
      <p
        className={`text-[1.0625rem] font-medium leading-relaxed break-words ${
          !isExpanded && isLongMessage
            ? 'line-clamp-4 whitespace-pre-line'
            : 'whitespace-pre-wrap'
        }`}
      >
        {item.content}
      </p>
      {isLongMessage && (
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
            className="mt-2 text-xs font-medium text-muted-foreground underline underline-offset-4 transition-[color,transform] duration-150 ease-out hover:text-foreground active:scale-[0.97]"
        >
          {isExpanded ? 'Collapse message' : 'Show full message'}
        </button>
      )}
    </Reveal>
  );
}

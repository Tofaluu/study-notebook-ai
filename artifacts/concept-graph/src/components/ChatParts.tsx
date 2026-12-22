import { useState } from 'react';
import type { Chat, HistoryItem } from '@/lib/db';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { Reveal } from './Reveal';

/** What an empty notebook shows. */
export function Welcome({ chat, onOpenDemo }: { chat: Chat; onOpenDemo: () => void }) {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-xl flex-col justify-center">
      <Reveal once={`welcome:${chat.id}`}>
        <div className="space-y-3 mb-6">
          <h2 className="font-serif text-3xl md:text-4xl font-semibold tracking-[-0.015em] text-foreground">
            {chat.title === 'New Session' ? 'Begin your session.' : chat.title}
          </h2>
          <p className="text-base md:text-lg leading-relaxed text-muted-foreground">
            Add lecture PDFs or images in the sidebar, then ask a question. Leave the box empty and press Send to get a summary of key concepts instead.
          </p>
        </div>

        <div className="mb-8 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border/60 bg-card/60 p-4 transition-colors hover:border-border hover:bg-card">
            <h3 className="text-sm font-semibold text-foreground mb-1">Click underlined terms</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Opens a dedicated page explaining the concept simply, with prerequisites it builds upon.
            </p>
          </div>
          <div className="rounded-xl border border-border/60 bg-card/60 p-4 transition-colors hover:border-border hover:bg-card">
            <h3 className="text-sm font-semibold text-foreground mb-1">Highlight &amp; ask follow-up</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Select any passage, then choose Ask about this.
            </p>
          </div>
        </div>

        {onOpenDemo && (
          <Button variant="outline" onClick={onOpenDemo} className="self-start gap-2 shadow-xs">
            Explore the demo notebook
          </Button>
        )}
      </Reveal>
    </div>
  );
}

export function DemoBanner() {
  const { user } = useAuth();
  return (
    <div className="rounded-xl bg-accent/60 px-5 py-4 text-sm leading-relaxed text-foreground" data-testid="demo-banner">
      <p>
        <span className="font-semibold">This is a demo notebook with pre-written answers.</span>{' '}
        Click an underlined term to open its concept page, or highlight any text to ask a follow-up.{' '}
        {user ? (
          'Ask your own question below or start a new notebook in the sidebar.'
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

import { Fragment, useEffect, useRef } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';

interface TrailBarProps {
  steps: Array<{ tabId: string; label: string }>;
  onGoTo: (index: number) => void;
}

/** How the reader got to this page, and the way back. */
export function TrailBar({ steps, onGoTo }: TrailBarProps) {
  const last = steps.length - 1;
  const listRef = useRef<HTMLOListElement>(null);
  // A long trail shows its end, which is where the reader is
  useEffect(() => { listRef.current?.scrollTo({ left: listRef.current.scrollWidth }); }, [steps[last].tabId]);

  return (
    <nav aria-label="How you got here" className="flex items-center gap-3 border-b border-border px-3 py-1.5 text-sm animate-in fade-in duration-200">
      <button
        type="button"
        onClick={() => onGoTo(last - 1)}
        title={`Back to ${steps[last - 1].label}`}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-accent px-3 font-semibold text-accent-foreground transition-[transform,background-color] duration-150 ease-out hover:bg-primary/20 active:scale-[0.97] [@media(pointer:coarse)]:h-10"
      >
        <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        Back
      </button>
      <ol ref={listRef} className="flex min-w-0 items-center gap-1 overflow-x-auto scrollbar-none">
        {steps.map((step, index) => (
          <Fragment key={step.tabId}>
            {index > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />}
            <li className="min-w-0 shrink-0">
              {index === last ? (
                <span aria-current="page" className="block max-w-56 truncate px-1 font-semibold text-foreground">{step.label}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => onGoTo(index)}
                  title={step.label}
                  className="block max-w-56 truncate rounded px-1 py-1 text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline max-md:max-w-32"
                >
                  {step.label}
                </button>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  );
}

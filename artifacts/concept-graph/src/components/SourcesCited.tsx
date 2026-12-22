import type { PageReference } from '@workspace/api-client-react';
import { ArrowUpRight, Check } from 'lucide-react';
import { useSourcePage } from './SourcePagePanel';

// The PDF reader is large, so it starts loading when someone reaches for a citation
const preloadReader = () => void import('@/lib/pdf');

/** The lecture pages an answer drew from. Each one opens its page with the quote marked. */
export function SourcesCited({ refs }: { refs?: PageReference[] }) {
  const { canOpen, openPage } = useSourcePage();
  if (!refs || refs.length === 0) return null;
  return (
    <section className="mt-10 border-t border-border/60 pt-6">
      <h3 className="mb-2 text-sm font-semibold text-muted-foreground">Sources cited</h3>
      <ul className="-mx-3 space-y-0.5">
        {refs.map((ref, i) => (
          <li key={i}>
            <button
              type="button"
              disabled={!canOpen(ref)}
              onClick={() => openPage(ref)}
              onPointerEnter={preloadReader}
              className="group/cite w-full rounded-lg px-3 py-3 text-left text-sm transition-colors enabled:hover:bg-foreground/5 disabled:cursor-default"
            >
              <span className="flex items-center gap-2 font-semibold text-foreground">
                <span className="min-w-0 truncate" title={ref.sourceName}>{ref.sourceName}</span>
                <span className="shrink-0 font-normal text-muted-foreground">p. {ref.pageNumber}</span>
                {ref.verified && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent-foreground" title="This quote was found on the page">
                    <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> Quote checked
                  </span>
                )}
                {ref.verified === false && (
                  <span className="shrink-0 text-xs font-medium text-muted-foreground" title="These exact words are not on the page">
                    Not an exact quote
                  </span>
                )}
                {canOpen(ref) && (
                  <ArrowUpRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-out group-hover/cite:-translate-y-0.5 group-hover/cite:translate-x-0.5" strokeWidth={1.75} aria-hidden="true" />
                )}
              </span>
              <span className="mt-1 line-clamp-2 font-serif italic leading-relaxed text-muted-foreground">
                {ref.verified === false ? ref.excerpt : `“${ref.excerpt}”`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One citation in a line of text's worth of space. */
export function SourceLink({ source }: { source: PageReference }) {
  const { canOpen, openPage } = useSourcePage();
  return (
    <button
      type="button"
      disabled={!canOpen(source)}
      onClick={() => openPage(source)}
      onPointerEnter={preloadReader}
      className="mt-2 inline-flex max-w-full items-center gap-1 text-sm font-semibold text-accent-foreground enabled:hover:underline"
    >
      <span className="truncate">{source.sourceName}</span>
      <span className="shrink-0">p. {source.pageNumber}</span>
      {canOpen(source) && <ArrowUpRight className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
    </button>
  );
}

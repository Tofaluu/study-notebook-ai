import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronsLeft, Pin } from 'lucide-react';
import type { buildRail, compileNotebook } from '@/lib/reader/notebook';

const TOC_PINNED_STORAGE_KEY = 'study-notebook-reader-toc-pinned';

interface ReaderContentsProps {
  notebook: ReturnType<typeof compileNotebook>;
  railItems: ReturnType<typeof buildRail>;
  activeId: string | null;
  onGo: (sectionId: string) => void;
}

/** The table of contents on wide screens: a thin rail at the edge that opens on hover and can be kept open. */
export function ReaderContents({ notebook, railItems, activeId, onGo }: ReaderContentsProps) {
  const { chapters, conceptTabs, glossaryTerms, allCitedRefs } = notebook;
  const [collapsedTocChapters, setCollapsedTocChapters] = useState<Set<string>>(new Set());
  const [isTocPinned, setIsTocPinned] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(TOC_PINNED_STORAGE_KEY);
      return saved ? JSON.parse(saved) : false;
    } catch {
      return false;
    }
  });
  const [isTocHovered, setIsTocHovered] = useState(false);
  const hoverCloseTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(TOC_PINNED_STORAGE_KEY, JSON.stringify(isTocPinned));
    } catch {
      // ignore storage errors
    }
  }, [isTocPinned]);

  const handleTocMouseEnter = () => {
    if (hoverCloseTimeoutRef.current) {
      window.clearTimeout(hoverCloseTimeoutRef.current);
      hoverCloseTimeoutRef.current = null;
    }
    setIsTocHovered(true);
  };

  const handleTocMouseLeave = () => {
    hoverCloseTimeoutRef.current = window.setTimeout(() => {
      setIsTocHovered(false);
    }, 150);
  };

  const isTocPanelOpen = isTocPinned || isTocHovered;

  const go = (sectionId: string) => {
    if (!isTocPinned) setIsTocHovered(false);
    onGo(sectionId);
  };

  return (
    <div
      onMouseEnter={handleTocMouseEnter}
      onMouseLeave={handleTocMouseLeave}
      className="hidden lg:block sticky top-6 z-30 h-0 w-fit pl-3 md:pl-5 print:hidden"
    >
      {/* Minimized Notion Line Rail */}
      <button
        type="button"
        aria-label="Open Table of Contents"
        aria-expanded={isTocPanelOpen}
        onClick={() => setIsTocPinned(true)}
        className={`group flex flex-col gap-2 rounded-lg py-2.5 px-2 transition-[opacity,transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] ${
          isTocPanelOpen
            ? 'opacity-0 pointer-events-none -translate-x-1.5'
            : 'opacity-100 hover:bg-muted/60'
        }`}
      >
        {railItems.slice(0, 28).map((item) => {
          const isActive = activeId === item.id;
          const widthClass =
            item.level === 1
              ? 'w-4'
              : item.level === 2
                ? 'w-3 ml-1'
                : 'w-2 ml-2';
          return (
            <span
              key={item.id}
              className={`block h-[2px] rounded-full transition-[background-color,transform] duration-150 ease-out ${widthClass} ${
                isActive
                  ? 'bg-foreground scale-x-110'
                  : 'bg-muted-foreground/35 group-hover:bg-muted-foreground/60'
              }`}
            />
          );
        })}
      </button>

      {/* Expanded Notion TOC Panel */}
      <aside
        aria-label="Table of Contents"
        className={`absolute left-3 md:left-5 top-0 w-64 rounded-xl border border-border/80 bg-card/95 backdrop-blur-md p-3.5 shadow-lg max-h-[calc(100dvh-7rem)] overflow-y-auto scrollbar-thin origin-top-left transition-[transform,opacity] duration-180 ease-[cubic-bezier(0.23,1,0.32,1)] ${
          isTocPanelOpen
            ? 'opacity-100 translate-x-0 scale-100 pointer-events-auto'
            : 'opacity-0 -translate-x-2 scale-[0.96] pointer-events-none'
        }`}
      >
        <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-border/50 pb-2">
          <span className="text-xs font-medium text-muted-foreground">
            Contents
          </span>
          <button
            type="button"
            onClick={() => {
              if (isTocPinned) {
                setIsTocPinned(false);
                setIsTocHovered(false);
              } else {
                setIsTocPinned(true);
              }
            }}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.95] ${
              isTocPinned
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
            title={isTocPinned ? 'Minimize to rail' : 'Keep open'}
            aria-label={isTocPinned ? 'Minimize table of contents' : 'Keep table of contents open'}
          >
            {isTocPinned ? (
              <ChevronsLeft className="h-3.5 w-3.5" />
            ) : (
              <Pin className="h-3 w-3" />
            )}
          </button>
        </div>

        <nav className="space-y-3 text-xs">
          {chapters.length > 0 && (
            <ul className="space-y-1">
              {chapters.map((ch) => {
                const chSectionId = `notebook-chapter-${ch.id}`;
                const isChActive = activeId === chSectionId;
                const hasChildren =
                  ch.subheadings.length > 0 || ch.followUps.length > 0;
                const isCollapsed = collapsedTocChapters.has(ch.id);

                return (
                  <li key={ch.id} className="space-y-0.5">
                    <div className="flex items-start gap-0.5">
                      {hasChildren && (
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedTocChapters((prev) => {
                              const next = new Set(prev);
                              if (next.has(ch.id)) next.delete(ch.id);
                              else next.add(ch.id);
                              return next;
                            })
                          }
                          className="mt-0.5 flex h-5 w-4 shrink-0 items-center justify-center rounded text-muted-foreground transition-[color,transform] duration-150 ease-out hover:text-foreground active:scale-[0.95]"
                          aria-label={isCollapsed ? 'Expand section' : 'Collapse section'}
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => go(chSectionId)}
                        className={`flex-1 rounded px-1.5 py-1 text-left transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.99] line-clamp-2 ${
                          isChActive
                            ? 'bg-muted font-medium text-foreground'
                            : 'text-foreground/85 hover:bg-muted/60 hover:text-foreground'
                        }`}
                      >
                        {ch.aiItem.explanation?.title}
                      </button>
                    </div>

                    {hasChildren && !isCollapsed && (
                      <ul className="ml-2 space-y-0.5 border-l border-border/60 pl-2">
                        {ch.subheadings.map((sub) => {
                          const isSubActive = activeId === sub.id;
                          return (
                            <li key={sub.id}>
                              <button
                                type="button"
                                onClick={() => go(sub.id)}
                                className={`w-full rounded px-1.5 py-0.5 text-left transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.99] line-clamp-1 ${
                                  isSubActive
                                    ? 'bg-muted font-medium text-foreground'
                                    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                                }`}
                              >
                                {sub.text}
                              </button>
                            </li>
                          );
                        })}
                        {ch.followUps.map((fu) => {
                          const fuId = `notebook-followup-${fu.id}`;
                          const isFuActive = activeId === fuId;
                          return (
                            <li key={fu.id}>
                              <button
                                type="button"
                                onClick={() => go(fuId)}
                                className={`w-full rounded px-1.5 py-0.5 text-left transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.99] line-clamp-1 ${
                                  isFuActive
                                    ? 'bg-muted font-medium text-foreground'
                                    : 'text-muted-foreground/85 hover:bg-muted/50 hover:text-foreground'
                                }`}
                              >
                                ↳ {fu.explanation?.title || fu.question}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {conceptTabs.length > 0 && (
            <div className="pt-2 border-t border-border/50">
              <p className="mb-1 px-1.5 text-xs font-medium text-muted-foreground">
                Concepts
              </p>
              <ul className="space-y-0.5">
                {conceptTabs.map((ct) => {
                  const ctId = `notebook-concept-${ct.id}`;
                  const isCtActive = activeId === ctId;
                  return (
                    <li key={ct.id}>
                      <button
                        type="button"
                        onClick={() => go(ctId)}
                        className={`w-full rounded px-1.5 py-0.5 text-left transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.99] line-clamp-1 ${
                          isCtActive
                            ? 'bg-muted font-medium text-foreground'
                            : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                        }`}
                      >
                        {ct.explanation?.title || ct.term}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {(glossaryTerms.length > 0 || allCitedRefs.length > 0) && (
            <div className="pt-2 border-t border-border/50 space-y-0.5">
              {glossaryTerms.length > 0 && (
                <button
                  type="button"
                  onClick={() => go('notebook-glossary')}
                  className={`w-full rounded px-1.5 py-1 text-left transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.99] ${
                    activeId === 'notebook-glossary'
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                  }`}
                >
                  Glossary ({glossaryTerms.length})
                </button>
              )}
              {allCitedRefs.length > 0 && (
                <button
                  type="button"
                  onClick={() => go('notebook-sources')}
                  className={`w-full rounded px-1.5 py-1 text-left transition-[color,background-color,transform] duration-150 ease-out active:scale-[0.99] ${
                    activeId === 'notebook-sources'
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                  }`}
                >
                  Sources ({allCitedRefs.length})
                </button>
              )}
            </div>
          )}
        </nav>
      </aside>
    </div>
  );
}

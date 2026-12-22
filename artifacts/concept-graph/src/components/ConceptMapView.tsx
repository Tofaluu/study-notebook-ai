import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildConceptMap,
  checkResult,
  conceptKey,
  edgeOfBox,
  gapsBetween,
  layoutMap,
  suggestNext,
  type Box,
  type MapNode,
  type MapPage,
} from '@workspace/study-core';
import { ArrowRight, Check, Maximize2, Minus, Plus, RotateCcw } from 'lucide-react';
import type { Chat } from '@/lib/db';
import { DEMO_CONCEPTS, DEMO_SOURCE_ID } from '@/lib/demo';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ConceptMapViewProps {
  chat: Chat;
  onOpenPage: (tabId: string) => void;
  onOpenConcept: (term: string, contextSnippet: string) => void;
}

function pagesOf(chat: Chat): MapPage[] {
  const chatTabId = chat.tabs.find((tab) => tab.type === 'chat')?.id ?? '';
  const pages: MapPage[] = [];

  for (const item of chat.history) {
    if (item.type !== 'ai' || !item.explanation) continue;
    pages.push({
      id: item.id,
      kind: 'answer',
      title: item.explanation.title,
      links: item.explanation.terms.map((term) => ({ term: term.term, definition: term.plainDefinition })),
    });
  }
  for (const tab of chat.tabs) {
    if (tab.type === 'chat') continue;
    const links = !tab.explanation ? []
      : 'prerequisiteTerms' in tab.explanation ? tab.explanation.prerequisiteTerms.map((term) => ({ term }))
      : tab.explanation.terms.map((term) => ({ term: term.term, definition: term.plainDefinition }));
    pages.push({
      id: tab.id,
      kind: tab.type,
      title: tab.customName || (tab.type === 'follow-up' ? tab.question : tab.title),
      term: tab.type === 'concept' ? tab.term : undefined,
      text: tab.explanation?.answerMarkdown,
      check: tab.type === 'concept' ? checkResult(tab.quiz) : undefined,
      links,
      openedFrom: tab.parentId === chatTabId ? undefined : tab.parentId,
    });
  }

  // The demo's concept pages are already written, so its links are known before they are opened
  if (chat.sources.some((source) => source.id === DEMO_SOURCE_ID)) {
    const known = new Map(pages.flatMap((page) => page.links.map((link) => [conceptKey(link.term), link.term])));
    for (const [term, concept] of Object.entries(DEMO_CONCEPTS)) {
      pages.push({
        id: `demo:${term}`,
        kind: 'concept',
        title: concept.title,
        term: known.get(conceptKey(term)) ?? term,
        text: concept.answerMarkdown,
        links: concept.prerequisiteTerms.map((prerequisite) => ({ term: prerequisite })),
        opened: false,
      });
    }
  }
  return pages;
}

const NODE_HEIGHT = { answer: 48, concept: 38, 'follow-up': 34 };
const NODE_MAX_WIDTH = { answer: 380, concept: 220, 'follow-up': 230 };
const NODE_FONT = { answer: "600 17px 'Source Serif 4 Variable', serif", concept: "600 15px 'Source Sans 3 Variable', sans-serif", 'follow-up': "italic 500 14px 'Source Serif 4 Variable', serif" };

function measure(nodes: MapNode[], room: number): Map<string, { width: number; height: number }> {
  const context = document.createElement('canvas').getContext('2d');
  return new Map(nodes.map((node) => {
    if (context) context.font = NODE_FONT[node.kind];
    const text = context?.measureText(node.label).width ?? node.label.length * 8;
    return [node.id, { width: Math.min(room, NODE_MAX_WIDTH[node.kind], Math.ceil(text) + (node.check ? 60 : 38)), height: NODE_HEIGHT[node.kind] }];
  }));
}

const stateOf = (node: MapNode) => node.check ?? (node.opened ? 'opened' : 'new');
const STATE_LABEL = { known: 'known', review: 'to review', opened: 'opened', new: 'not opened yet' };
const STATE_LOOK = {
  known: 'border-primary bg-primary text-primary-foreground',
  review: 'border-2 border-dashed border-primary map-tint text-foreground',
  opened: 'border-primary map-tint text-foreground',
  new: 'border-primary/40 bg-background text-foreground hover:border-primary',
};

interface Camera { x: number; y: number; zoom: number }

const clampZoom = (zoom: number) => Math.min(2, Math.max(0.35, zoom));

/** Centres the whole map; a big one stays readable and runs off the edges instead of shrinking to nothing. */
function fit(boxes: Box[], width: number, height: number, top: number, bottom: number): Camera {
  if (boxes.length === 0 || width === 0) return { x: width / 2, y: height / 2, zoom: 1 };
  const left = Math.min(...boxes.map((b) => b.x - b.width / 2));
  const right = Math.max(...boxes.map((b) => b.x + b.width / 2));
  const upper = Math.min(...boxes.map((b) => b.y - b.height / 2));
  const lower = Math.max(...boxes.map((b) => b.y + b.height / 2));
  const room = { width: width - 48, height: height - top - bottom };
  const zoom = Math.min(1.25, Math.max(0.62, Math.min(room.width / (right - left), room.height / (lower - upper))));
  return { x: width / 2 - ((left + right) / 2) * zoom, y: top + room.height / 2 - ((upper + lower) / 2) * zoom, zoom };
}

/** A line down the map weaves between the concepts on its way; one going up or across is straight. */
function lineBetween(boxes: Map<string, Box>, from: Box, to: Box): string {
  const end = { x: to.x, y: to.y - to.height / 2 - 6 };
  let at = { x: from.x, y: from.y + from.height / 2 };
  if (end.y <= at.y) {
    const [a, b] = [edgeOfBox(from, to), edgeOfBox(to, from, 5)];
    return `M${a.x} ${a.y}L${b.x} ${b.y}`;
  }
  let line = `M${at.x} ${at.y}`;
  const curveTo = (x: number, y: number) => {
    const bend = (y - at.y) / 2;
    line += `C${at.x} ${at.y + bend} ${x} ${y - bend} ${x} ${y}`;
    at = { x, y };
  };
  for (const gap of gapsBetween(boxes.values(), from, to)) {
    curveTo(gap.x, gap.top);
    line += `V${gap.bottom}`;
    at = { x: gap.x, y: gap.bottom };
  }
  curveTo(end.x, end.y);
  return line;
}

/** Every idea in the notebook, from the questions down to the foundations they rest on. Solid ones are known. */
export function ConceptMapView({ chat, onOpenPage, onOpenConcept }: ConceptMapViewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [focusId, setFocusId] = useState<string | null>(null);

  const map = useMemo(() => buildConceptMap(pagesOf(chat)), [chat]);
  const isWide = size.width > 720;
  const rowWidth = Math.min(980, size.width - 48);
  const { boxes, path } = useMemo(
    () => (size.width === 0 ? { boxes: new Map<string, Box>(), path: [] } : layoutMap(map, measure(map.nodes, rowWidth), rowWidth)),
    [map, rowWidth, size.width === 0],
  );
  // While one concept is in focus, every link it has is drawn, not just those on the path
  const pathKeys = useMemo(() => new Set(path.map((edge) => `${edge.from}>${edge.to}`)), [path]);
  const drawn = map.edges.filter((edge) => {
    if (pathKeys.has(`${edge.from}>${edge.to}`)) return true;
    // Two ideas that need each other already have a line between them
    return (edge.from === focusId || edge.to === focusId) && !pathKeys.has(`${edge.to}>${edge.from}`);
  });
  const fitted = () => fit([...boxes.values()], size.width, size.height, isWide ? 100 : 104, isWide ? 196 : 180);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(() => setSize({ width: frame.clientWidth, height: frame.clientHeight }));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setCamera(fitted()), [boxes, size.width, size.height]);

  // React's wheel listener is passive, and the page must not scroll behind the map
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = frame.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX - bounds.left, event.clientY - bounds.top);
    };
    frame.addEventListener('wheel', onWheel, { passive: false });
    return () => frame.removeEventListener('wheel', onWheel);
  }, []);

  const zoomAt = (factor: number, x: number, y: number) =>
    setCamera((current) => {
      const zoom = clampZoom(current.zoom * factor);
      const ratio = zoom / current.zoom;
      return { zoom, x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio };
    });

  const startPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest('button')) return;
    setFocusId(null);
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    let last = { x: event.clientX, y: event.clientY };
    const onMove = (move: PointerEvent) => {
      const dx = move.clientX - last.x;
      const dy = move.clientY - last.y;
      last = { x: move.clientX, y: move.clientY };
      setCamera((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
    };
    const stop = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('pointercancel', stop);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', stop);
    target.addEventListener('pointercancel', stop);
  };

  const open = (node: MapNode) => {
    if (node.pageId && node.kind !== 'answer') onOpenPage(node.pageId);
    else if (node.kind === 'answer') onOpenPage(chat.tabs.find((tab) => tab.type === 'chat')?.id ?? '');
    else onOpenConcept(node.label, node.definition ?? '');
  };

  const concepts = map.nodes.filter((node) => node.kind === 'concept');
  const openedCount = concepts.filter((node) => node.opened).length;
  const knownCount = concepts.filter((node) => node.check === 'known').length;
  const next = suggestNext(map);
  const focused = map.nodes.find((node) => node.id === focusId);
  const shown = focused ?? next;
  const near = useMemo(() => {
    if (!focusId) return null;
    const ids = new Set([focusId]);
    for (const { from, to } of map.edges) {
      if (from === focusId) ids.add(to);
      if (to === focusId) ids.add(from);
    }
    return ids;
  }, [focusId, map]);
  const labelOf = (id: string) => map.nodes.find((node) => node.id === id)?.label ?? '';
  const buildsOn = shown ? map.edges.filter((edge) => edge.from === shown.id).map((edge) => labelOf(edge.to)) : [];

  if (map.nodes.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <h2 className="mb-2 font-serif text-2xl font-semibold text-foreground">No concepts yet</h2>
        <p className="text-muted-foreground">Ask a question and its ideas will appear here.</p>
      </div>
    );
  }

  return (
    <section aria-label="Concept map" className="relative min-h-0 flex-1 overflow-hidden bg-background">
      <div
        ref={frameRef}
        onPointerDown={startPan}
        className="absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing"
      >
        <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}>
          <svg className="pointer-events-none absolute overflow-visible" width="1" height="1" aria-hidden="true">
            <defs>
              <marker id="map-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M1 1 7 4 1 7" fill="none" stroke="context-stroke" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </marker>
            </defs>
            {drawn.map((edge) => {
              const from = boxes.get(edge.from);
              const to = boxes.get(edge.to);
              if (!from || !to) return null;
              const isLit = focusId === edge.from || focusId === edge.to;
              return (
                <path
                  key={`${edge.from}>${edge.to}`}
                  d={lineBetween(boxes, from, to)}
                  fill="none"
                  strokeDasharray={pathKeys.has(`${edge.from}>${edge.to}`) ? undefined : '4 5'}
                  markerEnd="url(#map-arrow)"
                  strokeWidth={isLit ? 2 : 1.25}
                  className={cn('transition-[stroke,opacity] duration-150', isLit ? 'stroke-primary' : 'stroke-foreground/35', near && !isLit && 'opacity-30')}
                />
              );
            })}
          </svg>
          {map.nodes.map((node) => {
            const box = boxes.get(node.id);
            if (!box) return null;
            return (
              <button
                key={node.id}
                type="button"
                data-map-node={node.kind}
                aria-label={`${node.label}${node.kind === 'concept' ? `, ${STATE_LABEL[stateOf(node)]}` : ''}`}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setFocusId(node.id)}
                onPointerLeave={(event) => event.pointerType === 'mouse' && setFocusId(null)}
                onFocus={(event) => event.currentTarget.matches(':focus-visible') && setFocusId(node.id)}
                onBlur={() => setFocusId(null)}
                // Touch has no hover, so the first tap shows what a concept is and the second opens it
                onPointerUp={(event) => {
                  if (event.pointerType !== 'mouse' && focusId !== node.id) {
                    event.preventDefault();
                    event.currentTarget.dataset.tapped = 'first';
                    setFocusId(node.id);
                  }
                }}
                onClick={(event) => {
                  if (event.currentTarget.dataset.tapped) {
                    delete event.currentTarget.dataset.tapped;
                    return;
                  }
                  open(node);
                }}
                className={cn(
                  'absolute flex items-center justify-center truncate border px-4 transition-[opacity,background-color,border-color,box-shadow] duration-150 ease-out',
                  node.kind === 'answer' && 'rounded-lg border-foreground bg-foreground text-background',
                  node.kind === 'follow-up' && 'rounded-lg border-border bg-card text-muted-foreground hover:text-foreground',
                  node.kind === 'concept' && 'rounded-full',
                  node.kind === 'concept' && STATE_LOOK[stateOf(node)],
                  node.id === next?.id && 'ring-4 ring-primary/20',
                  near && !near.has(node.id) && 'opacity-30',
                )}
                style={{ left: box.x - box.width / 2, top: box.y - box.height / 2, width: box.width, height: box.height, font: NODE_FONT[node.kind] }}
              >
                {node.check === 'known' && <Check className="mr-1.5 h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />}
                {node.check === 'review' && <RotateCcw className="mr-1.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />}
                <span className="truncate">{node.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="pointer-events-none absolute left-5 top-5 md:left-8 md:top-6">
        <h2 className="font-serif text-2xl font-semibold text-foreground">Concept map</h2>
        <p className="mt-0.5 text-sm tabular-nums text-muted-foreground">{openedCount} of {concepts.length} opened{knownCount > 0 && ` · ${knownCount} known`} · foundations at the bottom</p>
      </div>

      <div className="absolute right-4 top-5 flex flex-col rounded-lg border border-border bg-card md:right-6 md:top-6">
        {([['Zoom in', Plus, () => zoomAt(1.25, size.width / 2, size.height / 2)], ['Zoom out', Minus, () => zoomAt(0.8, size.width / 2, size.height / 2)], ['Fit map', Maximize2, () => setCamera(fitted())]] as const).map(([label, Icon, action]) => (
          <button key={label} type="button" aria-label={label} title={label} onClick={action} className="flex h-9 w-9 items-center justify-center text-muted-foreground transition-colors hover:text-foreground">
            <Icon className="h-4 w-4" strokeWidth={1.75} />
          </button>
        ))}
      </div>

      {shown && (
        <div className="absolute inset-x-4 bottom-4 rounded-2xl border border-border bg-card px-5 py-4 shadow-[0_8px_30px_rgb(0,0,0,0.08)] md:inset-x-auto md:bottom-6 md:left-8 md:w-[27rem]" data-testid="map-card">
          {!focused && <p className="mb-0.5 text-sm font-semibold text-accent-foreground">{shown.check === 'review' ? 'Go over again' : shown.opened ? 'Check yourself' : 'Learn next'}</p>}
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <h3 className="truncate font-serif text-xl font-semibold text-foreground">{shown.label}</h3>
              {shown.definition && <p className="mt-1 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{shown.definition}</p>}
              <p className="mt-2 text-xs text-muted-foreground">
                {!focused && shown.supports > 0
                  ? `${shown.supports} other ${shown.supports === 1 ? 'concept builds' : 'concepts build'} on this.`
                  : buildsOn.length > 0 ? `${shown.kind === 'concept' ? 'Builds on' : 'Uses'} ${buildsOn.slice(0, 4).join(', ')}${buildsOn.length > 4 ? '…' : ''}` : ''}
              </p>
            </div>
            {/* Pressing it must not blur the concept first, which would swap the card */}
            <Button size="sm" className="shrink-0 gap-1.5" onPointerDown={(event) => event.preventDefault()} onClick={() => open(shown)}>
              Open <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

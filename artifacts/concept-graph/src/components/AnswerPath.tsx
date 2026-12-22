import { useMemo } from 'react';
import { conceptsOn, layoutMap, suggestNext, type ConceptMap } from '@workspace/study-core';
import { ArrowRight } from 'lucide-react';

interface AnswerPathProps {
  map: ConceptMap;
  answerId: string;
  onOpenConcept: (term: string, contextSnippet: string) => void;
  onShowMap: () => void;
}

const LINK = 'font-semibold text-accent-foreground underline-offset-4 hover:underline';

const DOT = { width: 40, height: 26 };

/** The whole map at a glance: filled for known, tinted for opened, hollow for new. */
function MiniMap({ map }: { map: ConceptMap }) {
  const { boxes, path } = useMemo(() => layoutMap(map, new Map(map.nodes.map((node) => [node.id, DOT])), 300), [map]);
  const all = [...boxes.values()];
  const left = Math.min(...all.map((box) => box.x)) - 24;
  const top = Math.min(...all.map((box) => box.y)) - 17;
  const width = Math.max(...all.map((box) => box.x)) + 24 - left;
  const height = Math.max(...all.map((box) => box.y)) + 17 - top;

  return (
    <svg viewBox={`${left} ${top} ${width} ${height}`} className="h-20 w-auto max-w-48" aria-hidden="true">
      {path.map(({ from, to }) => (
        <line key={`${from}>${to}`} x1={boxes.get(from)!.x} y1={boxes.get(from)!.y} x2={boxes.get(to)!.x} y2={boxes.get(to)!.y} className="stroke-primary/35" strokeWidth={2.5} />
      ))}
      {map.nodes.map((node) => {
        const box = boxes.get(node.id)!;
        const look = node.kind !== 'concept' ? 'fill-foreground stroke-foreground' : node.check === 'known' ? 'fill-primary stroke-primary' : node.opened ? 'fill-accent stroke-primary' : 'fill-background stroke-primary/70';
        return <rect key={node.id} x={box.x - DOT.width / 2} y={box.y - DOT.height / 2} width={DOT.width} height={DOT.height} rx={DOT.height / 2} strokeWidth={4} className={look} />;
      })}
    </svg>
  );
}

/** One line above an answer: how much of it the reader knows, and where to start. */
export function AnswerPath({ map, answerId, onOpenConcept, onShowMap }: AnswerPathProps) {
  const concepts = conceptsOn(map, answerId);
  if (concepts.length < 2) return null;
  const known = concepts.filter((concept) => concept.check === 'known').length;
  const next = suggestNext(map, concepts)?.node;

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-accent/60 px-4 py-2 font-sans text-sm text-foreground" data-testid="answer-path">
      <p>
        {known === 0 ? `Builds on ${concepts.length} concepts.` : `You know ${known} of ${concepts.length} concepts here.`}{' '}
        {next && (
          <button type="button" onClick={() => onOpenConcept(next.label, next.definition ?? '')} className={LINK}>
            {next.check === 'review' ? 'Go over' : known === 0 && !next.opened ? 'Start with' : 'Next:'} {next.label}
            <ArrowRight className="ml-1 inline h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </button>
        )}
      </p>
      <button type="button" onClick={onShowMap} className={`flex items-center gap-4 ${LINK}`}>
        <span className="hidden sm:block"><MiniMap map={map} /></span>
        See the map
      </button>
    </div>
  );
}

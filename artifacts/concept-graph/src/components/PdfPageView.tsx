import { useEffect, useRef, useState } from 'react';
import type { LectureSource } from '@workspace/api-client-react';
import { loadPdf } from '@/lib/pdf-files';
import { cn } from '@/lib/utils';
import type { PageArea } from '@/lib/pdf';

type OpenPdf = Awaited<ReturnType<typeof import('@/lib/pdf').openPdf>>;

interface PdfPageViewProps {
  source: LectureSource;
  pageNumber: number;
  excerpt: string;
  /** The page as text: read out by screen readers, and shown when the PDF isn't on this device */
  children: React.ReactNode;
}

/** The lecture page as it was printed, with the quote marked on it. */
export function PdfPageView({ source, pageNumber, excerpt, children }: PdfPageViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<OpenPdf | 'loading' | 'missing'>('loading');
  const [marks, setMarks] = useState<PageArea[]>([]);
  const [isDrawn, setIsDrawn] = useState(false);

  useEffect(() => {
    let closed = false;
    let opened: OpenPdf | undefined;
    setPdf('loading');
    void (async () => {
      try {
        const data = await loadPdf(source);
        if (data && !closed) opened = await (await import('@/lib/pdf')).openPdf(data);
      } catch (error) {
        console.warn('Could not open the PDF:', error);
      }
      if (closed) void opened?.loadingTask.destroy();
      else setPdf(opened ?? 'missing');
    })();
    return () => {
      closed = true;
      void opened?.loadingTask.destroy();
    };
  }, [source.id]);

  useEffect(() => {
    if (typeof pdf === 'string') return;
    let stale = false;
    setMarks([]);
    void (async () => {
      try {
        const { drawPage } = await import('@/lib/pdf');
        // Drawn off screen first, so turning a page never flashes blank
        const drawn = document.createElement('canvas');
        const areas = await drawPage(await pdf.getPage(pageNumber), drawn, frameRef.current!.clientWidth, excerpt);
        const canvas = canvasRef.current;
        if (stale || !canvas) return;
        canvas.width = drawn.width;
        canvas.height = drawn.height;
        canvas.getContext('2d')!.drawImage(drawn, 0, 0);
        setMarks(areas);
        setIsDrawn(true);
      } catch (error) {
        if (stale) return;
        console.warn('Could not draw the page:', error);
        setPdf('missing');
      }
    })();
    return () => { stale = true; };
  }, [pdf, pageNumber, excerpt]);

  if (pdf === 'missing') return children;
  return (
    <>
      <div ref={frameRef} className={cn('relative overflow-hidden rounded-lg border border-border/60', isDrawn ? 'bg-white' : 'aspect-[4/5] animate-pulse bg-muted')} aria-hidden="true">
        <canvas ref={canvasRef} className={cn('w-full', isDrawn ? 'block animate-in fade-in duration-200' : 'hidden')} />
        {marks.map((mark, i) => (
          <div
            key={i}
            data-testid="quote-mark"
            ref={i === 0 ? (node) => { node?.scrollIntoView({ block: 'nearest' }); } : undefined}
            className="absolute rounded-[2px] bg-[#0f8f7a]/25 mix-blend-multiply animate-in fade-in duration-300"
            style={{ left: `${mark.left}%`, top: `${mark.top}%`, width: `${mark.width}%`, height: `${mark.height}%` }}
          />
        ))}
      </div>
      <div className="sr-only">{children}</div>
    </>
  );
}

import React, { useState } from 'react';
import { FileText, Loader2, Trash2, UploadCloud } from 'lucide-react';
import type { LectureSource } from '@workspace/api-client-react';
import { MAX_SOURCE_CHARS, sourceLength } from '@workspace/study-core';
import { readFiles } from '@/lib/read-files';
import { SectionMenu } from '@/components/SectionMenu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface MaterialsPanelProps {
  sources: LectureSource[];
  onSetSources: (sources: LectureSource[]) => void;
}

/** The notebook's lecture files, and the box that adds more. */
export function MaterialsPanel({ sources, onSetSources }: MaterialsPanelProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const menuRef = React.useRef<HTMLButtonElement>(null);

  const addFiles = async (files: File[]) => {
    if (files.length === 0 || isUploading) return;
    setIsUploading(true);
    const { sources: added, problem } = await readFiles(files);
    setIsUploading(false);
    setUploadError(problem);
    if (added.length > 0) onSetSources([...sources, ...added]);
  };

  // Files dropped anywhere on the page arrive as an event
  const addFilesRef = React.useRef(addFiles);
  addFilesRef.current = addFiles;
  React.useEffect(() => {
    const onDropped = (event: Event) => void addFilesRef.current((event as CustomEvent<File[]>).detail);
    window.addEventListener('upload-pdfs', onDropped);
    return () => window.removeEventListener('upload-pdfs', onDropped);
  }, []);

  return (
    <div className="p-4 space-y-4 shrink-0">
      <div className="flex min-h-8 items-center justify-between px-2">
        <h2 className="text-sm font-medium text-muted-foreground">Materials</h2>
        {sources.length > 0 && (
          <>
            <SectionMenu
              label="More material actions"
              buttonRef={menuRef}
              items={[{ label: 'Remove all materials…', onSelect: () => setIsConfirming(true) }]}
            />
            <AlertDialog open={isConfirming} onOpenChange={setIsConfirming}>
              <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); menuRef.current?.focus(); }}>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove all materials?</AlertDialogTitle>
                  <AlertDialogDescription>
                    The {sources.length === 1 ? 'file' : `${sources.length} files`} attached to this notebook will be removed. Answers you already have stay, but new questions won’t see these files.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => onSetSources([])} variant="destructive">
                    Remove all
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </div>

      <label
        onDragEnter={(e) => { e.preventDefault(); if (!isUploading) setIsDragging(true); }}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = isUploading ? 'none' : 'copy'; }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false); }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void addFiles(Array.from(e.dataTransfer.files));
        }}
        className={`group flex h-28 w-full flex-col items-center justify-center rounded-xl border-2 border-dashed bg-card transition-[transform,border-color,background-color] duration-150 ease-out active:scale-[0.99] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring ${
          isUploading ? 'cursor-wait opacity-70 border-border'
            : isDragging ? 'cursor-copy border-primary bg-primary/10'
            : 'cursor-pointer border-border hover:border-foreground/30 hover:bg-foreground/[0.03]'
        }`}
      >
        <div className="flex flex-col items-center justify-center pt-4 pb-4">
          {isUploading ? <Loader2 className="w-6 h-6 text-muted-foreground animate-spin mb-2" strokeWidth={1.75} /> : <UploadCloud className="w-6 h-6 text-muted-foreground group-hover:text-foreground mb-2 transition-colors" strokeWidth={1.75} />}
          <p className="px-2 text-center text-sm font-medium text-foreground">
            {isUploading ? 'Reading files…' : isDragging ? 'Drop to add' : 'Add PDFs or images'}
          </p>
          {!isUploading && !isDragging && <p className="text-xs text-muted-foreground">or drop them here</p>}
        </div>
        <input type="file" className="sr-only" aria-label="Add PDFs or images" accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" multiple onChange={(e) => {
              void addFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }} disabled={isUploading} />
      </label>
      {uploadError && <p role="alert" className="px-2 text-xs text-destructive">{uploadError}</p>}

      {sourceLength(sources) > MAX_SOURCE_CHARS && (
        <p className="px-2 text-xs text-muted-foreground">That’s a lot of pages. Each answer uses the ones closest to your question.</p>
      )}

      <ul className="space-y-2">
        {sources.map(s => (
          <li
            key={s.id}
            className="group relative flex items-start gap-3 rounded-xl border border-border bg-card p-3"
          >
            {s.type === 'image' && s.base64Data ? <div className="w-8 h-8 rounded shrink-0 overflow-hidden bg-muted flex items-center justify-center"><img src={s.base64Data} alt={s.name} className="w-full h-full object-cover" /></div> : <FileText className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" strokeWidth={1.75} />}
            <div className="flex-1 min-w-0 pr-8">
              <p className="text-sm font-medium text-foreground truncate" title={s.name}>{s.name}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{s.type === 'image' ? 'Image' : `${s.pageCount} ${s.pageCount === 1 ? 'page' : 'pages'}`}</p>
            </div>
            <button
              onClick={() => onSetSources(sources.filter(src => src.id !== s.id))}
              aria-label={`Remove ${s.name}`}
              title="Remove"
              className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive opacity-0 transition-[transform,opacity,background-color,color] duration-150 ease-out group-hover:opacity-100 group-focus-within:opacity-100 active:scale-90 [@media(hover:none)]:opacity-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

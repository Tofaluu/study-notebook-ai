import React from 'react';
import type { LectureSource, StudyModel } from '@workspace/api-client-react';
import { Mic, NotebookPen, Send, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ModelPicker } from './ModelPicker';
import { VoiceBannerDock } from './VoiceBanner';
import { useVoice } from './VoiceProvider';

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  hasSources: boolean;
  isPending: boolean;
  showsVoiceBar: boolean;
  model: StudyModel;
  onModelChange: (model: StudyModel) => void;
  onSend: () => void;
  onStop: () => void;
  onAddNote: () => void;
  /** Images pasted into the question become materials */
  onAddSources: (sources: LectureSource[]) => void;
}

export function Composer({ value, onChange, hasSources, isPending, showsVoiceBar, model, onModelChange, onSend, onStop, onAddNote, onAddSources }: ComposerProps) {
  const voice = useVoice();
  const isVoiceSupported = !!voice?.isSupported;
  const isListening = !!voice?.isListening;

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items);
    const imageItems = items.filter(item => item.type.startsWith('image/'));
    
    if (imageItems.length > 0) {
      e.preventDefault();
      const newSources: LectureSource[] = [];
      for (const item of imageItems) {
        const file = item.getAsFile();
        if (!file) continue;
        
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        
        newSources.push({
          id: crypto.randomUUID(),
          name: file.name || `Pasted Image ${new Date().toLocaleTimeString()}`,
          type: 'image' as const,
          text: `[Pasted Image: ${file.name || 'image'}]`,
          base64Data: base64,
          mimeType: file.type,
          pageCount: 1,
          pages: [{ pageNumber: 1, text: `[Pasted Image: ${file.name || 'image'}]` }]
        });
      }
      onAddSources(newSources);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  };

  return (
    <div className="sticky bottom-0 mt-auto w-full bg-background/95 backdrop-blur-xs px-4 pb-4 pt-3">
      {showsVoiceBar && <VoiceBannerDock anchor="composer" />}
      <div className="relative mx-auto flex max-w-[46rem] items-end gap-2 sm:gap-3 rounded-2xl border border-border/80 bg-card p-2 shadow-[0_8px_30px_rgb(0,0,0,0.06)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.3)] transition-[border-color,box-shadow] duration-200 focus-within:border-foreground/30 focus-within:shadow-[0_12px_36px_rgb(0,0,0,0.1)] dark:focus-within:shadow-[0_12px_36px_rgb(0,0,0,0.4)]">
        <Textarea
          autoFocus
          aria-label={hasSources ? 'Ask about your materials' : 'Ask a question'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
            onPaste={handlePaste}
          placeholder={hasSources ? "Ask about your materials..." : "Ask a question..."}
          className="min-h-[52px] max-h-48 resize-none border-0 bg-transparent px-3 sm:px-4 py-3.5 text-[1.0625rem] shadow-none focus-visible:outline-none focus-visible:ring-0 scrollbar-thin"
          rows={1}
        />
        {isVoiceSupported && (
          <Button
            type="button"
            size="icon"
            variant={isListening ? "default" : "ghost"}
            aria-label={isListening ? "Stop voice listening" : "Start voice listening"}
            title={isListening ? "Listening... (click to stop)" : "Voice input: hold to talk, or tap and speak (hold Ctrl+Space from the keyboard)"}
            // Held presses must not open the long-press menu or select text on touch screens
            className={`h-[52px] w-[52px] shrink-0 touch-manipulation select-none rounded-lg transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.97] [-webkit-touch-callout:none] ${
              isListening
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={voice?.micPointerDown}
            onPointerUp={voice?.micPointerUp}
            onPointerCancel={voice?.micPointerUp}
            // Keyboard and touch press the button by tap
            onClick={voice?.micClick}
          >
            <Mic className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        )}
        {isPending ? (
          <Button size="icon" variant="outline" aria-label="Stop generating (Escape)" title="Stop (Esc)" className="h-[52px] w-[52px] shrink-0 rounded-lg border-border/80 bg-background" onClick={onStop}>
            <Square className="h-4 w-4 fill-current" aria-hidden="true" />
          </Button>
        ) : (
          <Button size="icon" aria-label="Send" className="h-[52px] w-[52px] shrink-0 rounded-lg" disabled={!value.trim() && !hasSources} onClick={onSend}>
            <Send className="ml-0.5 h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        )}
      </div>
      <div className="mx-auto mt-2 flex max-w-[46rem] items-center gap-3 px-1 text-xs text-muted-foreground">
        <ModelPicker value={model} onChange={onModelChange} />
        <button
          type="button"
          onClick={onAddNote}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-muted hover:text-foreground active:scale-95"
        >
          <NotebookPen className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Add note</span>
        </button>
        <span className="hidden min-w-0 flex-1 truncate md:block">Highlight any part of an answer to ask a follow-up about that passage.</span>
        {isVoiceSupported && (
          <span className="hidden shrink-0 items-center gap-1.5 lg:inline-flex">
            <Mic className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> Hold Ctrl+Space to talk
          </span>
        )}
      </div>
    </div>
  );
}

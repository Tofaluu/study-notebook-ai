import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Eye, EyeOff, MoreHorizontal, Pencil, RotateCcw, Trash2, type LucideIcon } from 'lucide-react';
import type { HistoryItem } from '@/lib/db';
import { editItem, restoreOriginal } from '@/lib/history-edits';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SelectableAnswer } from './SelectableAnswer';
import { SourcesCited } from './SourcesCited';

interface NotebookCardProps {
  /** An answer or a personal note */
  item: HistoryItem;
  /** A new note opens ready to type in */
  startsEditing?: boolean;
  onUpdate: (updater: (item: HistoryItem) => HistoryItem) => void;
  onDelete: () => void;
  onTermClick: (term: string, contextSnippet: string) => void;
  onFollowUp: (selectedText: string, question: string, answerContext: string) => void;
  /** Shown between an answer's title and its text */
  path?: React.ReactNode;
  /** Wraps an answer's text, for its entrance */
  wrapAnswer: (answer: React.ReactNode) => React.ReactNode;
}

/** One card of the notebook, which can be edited, pinned, hidden from the reader or deleted. */
export function NotebookCard({ item, startsEditing = false, onUpdate, onDelete, onTermClick, onFollowUp, path, wrapAnswer }: NotebookCardProps) {
  const [isEditing, setIsEditing] = useState(startsEditing);
  const isNote = item.type === 'note';
  const title = isNote ? item.noteTitle || 'Personal note' : item.explanation!.title;

  const actions = <CardActions item={item} onEdit={() => setIsEditing(true)} onUpdate={onUpdate} onDelete={onDelete} />;
  const editor = (
    <CardEditor
      item={item}
      title={title}
      onTermClick={onTermClick}
      onCancel={() => {
        setIsEditing(false);
        if (isNote && !item.content.trim()) onDelete();
      }}
      onSave={(nextTitle, nextBody) => {
        setIsEditing(false);
        if (isNote && !nextBody) onDelete();
        else onUpdate((current) => editItem(current, nextTitle, nextBody));
      }}
    />
  );

  const labels = [isNote && 'Personal note', item.originalAnswerMarkdown !== undefined && 'Edited', item.hiddenInReader && 'Hidden from Read Notebook'].filter(Boolean);
  const labelLine = labels.length > 0 && <p className="mt-1.5 text-xs text-muted-foreground">{labels.join(' · ')}</p>;

  return (
    <article
      {...(isNote ? { 'data-note-id': item.id } : { 'data-answer-id': item.id })}
      className={cn(
        'group/card w-full rounded-2xl border px-5 py-6 transition-opacity duration-200 ease-out',
        isNote ? 'border-border/70 bg-muted/35 @2xl:px-10 @2xl:py-8' : 'border-border/60 bg-card @lg:px-8 @2xl:px-12 @2xl:py-10',
        item.hiddenInReader && !isEditing && 'opacity-65',
      )}
    >
      {isEditing ? (
        editor
      ) : isNote ? (
        <>
          <div className="mb-5 flex items-start justify-between gap-3 border-b border-border/50 pb-4">
            <div className="min-w-0">
              <h2 className="font-serif text-2xl font-semibold tracking-[-0.01em] text-foreground md:text-3xl">{title}</h2>
              {labelLine}
            </div>
            {actions}
          </div>
          <MarkdownRenderer content={item.content} terms={[]} onTermClick={onTermClick} />
        </>
      ) : (
        wrapAnswer(
          <>
            <SelectableAnswer
              title={title}
              header={
                <>
                  <div className="mb-6 flex items-start justify-between gap-4 border-b border-border/50 pb-4">
                    <div className="min-w-0">
                      <h2 className="font-serif text-3xl font-semibold tracking-[-0.01em] text-foreground @2xl:text-4xl">{title}</h2>
                      {labelLine}
                    </div>
                    {actions}
                  </div>
                  {path}
                </>
              }
              content={item.explanation!.answerMarkdown}
              terms={item.explanation!.terms}
              onTermClick={onTermClick}
              onFollowUp={onFollowUp}
            />
            <SourcesCited refs={item.explanation!.sourceRefs} />
          </>,
        )
      )}
    </article>
  );
}

interface CardEditorProps {
  item: HistoryItem;
  title: string;
  onTermClick: NotebookCardProps['onTermClick'];
  onCancel: () => void;
  onSave: (title: string, body: string) => void;
}

function CardEditor({ item, title, onTermClick, onCancel, onSave }: CardEditorProps) {
  const isNote = item.type === 'note';
  const [draftTitle, setDraftTitle] = useState(title);
  const [draft, setDraft] = useState(isNote ? item.content : item.explanation!.answerMarkdown);
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const height = isNote ? 'min-h-[160px]' : 'min-h-[240px]';
  const save = () => onSave(draftTitle.trim() || title, draft.trim());

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3">
        <input
          type="text"
          aria-label={isNote ? 'Note title' : 'Answer title'}
          value={draftTitle}
          onChange={(e) => setDraftTitle(e.target.value)}
          placeholder={isNote ? 'Note title' : undefined}
          className={cn('min-w-0 flex-1 bg-transparent font-serif text-2xl font-semibold text-foreground outline-none placeholder:text-muted-foreground', !isNote && 'md:text-3xl')}
        />
        <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
          {(['write', 'preview'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={mode === option}
              onClick={() => setMode(option)}
              className={cn('rounded-md px-2.5 py-1 font-medium capitalize transition-colors', mode === option ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      {mode === 'write' ? (
        <Textarea
          autoFocus
          aria-label={isNote ? 'Note content' : 'Answer content'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              save();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
          placeholder={isNote ? 'Write your own summary, formula sheet, or Markdown + $LaTeX$ notes…' : undefined}
          className={cn('resize-y font-sans text-sm leading-relaxed', height)}
        />
      ) : (
        <div className={cn('rounded-lg border border-border/60 bg-background/40 p-4', height)}>
          {draft.trim() ? (
            <MarkdownRenderer content={draft} terms={item.explanation?.terms ?? []} onTermClick={onTermClick} />
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
          )}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {isNote ? 'Markdown & $LaTeX$ supported · Ctrl+Enter to save' : 'Ctrl+Enter to save · Esc to cancel'}
        </span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" onClick={save}>
            {isNote ? 'Save note' : 'Save changes'}
          </Button>
        </div>
      </div>
    </div>
  );
}

const ACTION_BUTTON = 'flex h-8 w-8 items-center justify-center rounded-md transition-[transform,background-color,color] duration-150 ease-out active:scale-90';
const QUIET = 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground';

interface CardActionsProps {
  item: HistoryItem;
  onEdit: () => void;
  onUpdate: NotebookCardProps['onUpdate'];
  onDelete: () => void;
}

function CardActions({ item, onEdit, onUpdate, onDelete }: CardActionsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const kind = item.type === 'note' ? 'note' : 'answer';

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const menuItem = (Icon: LucideIcon, label: string, onSelect: () => void, isDanger = false) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setIsOpen(false);
        onSelect();
      }}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors',
        isDanger ? 'text-destructive hover:bg-destructive/10' : 'text-foreground hover:bg-foreground/5',
      )}
    >
      <Icon className="h-4 w-4" strokeWidth={1.75} />
      {label}
    </button>
  );

  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-1 pt-1 transition-opacity duration-150',
        item.pinned || isOpen ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 [@media(hover:none)]:opacity-100',
      )}
    >
      <button
        type="button"
        aria-pressed={!!item.pinned}
        aria-label={`${item.pinned ? 'Unpin' : 'Pin'} ${kind}`}
        title={item.pinned ? 'Pinned to key takeaways' : 'Pin to key takeaways'}
        onClick={() => onUpdate((current) => ({ ...current, pinned: !current.pinned }))}
        className={cn(ACTION_BUTTON, item.pinned ? 'bg-primary/10 text-primary' : QUIET)}
      >
        <Bookmark className={cn('h-4 w-4', item.pinned && 'fill-current')} strokeWidth={1.75} />
      </button>
      <button type="button" aria-label={`Edit ${kind}`} title={`Edit ${kind}`} onClick={onEdit} className={cn(ACTION_BUTTON, QUIET)}>
        <Pencil className="h-4 w-4" strokeWidth={1.75} />
      </button>
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={`More ${kind} actions`}
          onClick={() => setIsOpen(!isOpen)}
          className={cn(ACTION_BUTTON, QUIET)}
        >
          <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
        </button>
        {isOpen && (
          <div role="menu" className="absolute right-0 top-9 z-20 min-w-52 rounded-lg border border-border bg-popover p-1 shadow-md animate-in fade-in zoom-in-95 duration-100 ease-out">
            {menuItem(
              item.hiddenInReader ? Eye : EyeOff,
              item.hiddenInReader ? 'Show in Read Notebook' : 'Hide from Read Notebook',
              () => onUpdate((current) => ({ ...current, hiddenInReader: !current.hiddenInReader })),
            )}
            {item.originalAnswerMarkdown !== undefined && menuItem(RotateCcw, 'Reset to original', () => onUpdate(restoreOriginal))}
            {menuItem(Trash2, kind === 'note' ? 'Delete note' : 'Delete turn', onDelete, true)}
          </div>
        )}
      </div>
    </div>
  );
}

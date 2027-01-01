import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { MAX_BOOKMARK_NOTE_LENGTH, type BookmarkKind } from '../lib/bookmarks.ts';
import { useBookmarks } from '../providers/BookmarksProvider.tsx';

interface BookmarkButtonProps {
  kind: BookmarkKind;
  slug: string;
  title: string;
  href: string;
  section?: string;
  date?: string;
}

export function BookmarkButton({ kind, slug, title, href, section, date }: BookmarkButtonProps) {
  const { isBookmarked, toggle, setNote } = useBookmarks();
  const [saveFailed, setSaveFailed] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [draftNote, setDraftNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const noteInputId = useId();
  const active = isBookmarked(kind, slug);

  const closeNotePrompt = useCallback((restoreFocus = false) => {
    setNoteOpen(false);
    setDraftNote('');
    setNoteError(null);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!noteOpen) return;
    textareaRef.current?.focus();

    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapperRef.current?.contains(event.target)) {
        closeNotePrompt(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      closeNotePrompt(true);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [noteOpen, closeNotePrompt]);

  useEffect(() => {
    if (!active) closeNotePrompt(false);
  }, [active, closeNotePrompt]);

  const onBookmarkClick = () => {
    const ok = toggle({
      kind,
      slug,
      title,
      href,
      ...(section ? { section } : {}),
      ...(date ? { date } : {}),
    });
    setSaveFailed(!ok);
    if (!active && ok) {
      setDraftNote('');
      setNoteError(null);
      setNoteOpen(true);
    } else {
      closeNotePrompt(false);
    }
  };

  const saveNote = () => {
    const trimmed = draftNote.trim();
    if (trimmed.length > MAX_BOOKMARK_NOTE_LENGTH) {
      setNoteError(`Notes are limited to ${MAX_BOOKMARK_NOTE_LENGTH} characters.`);
      return;
    }
    if (trimmed && !setNote(kind, slug, trimmed)) {
      setNoteError('Could not save bookmark note in browser storage.');
      return;
    }
    closeNotePrompt(true);
  };

  return (
    <div className="bookmark-control" ref={wrapperRef}>
      <button
        ref={buttonRef}
        type="button"
        className={active ? 'bookmark-btn active' : 'bookmark-btn'}
        aria-pressed={active}
        aria-label={active ? 'Remove bookmark' : 'Bookmark this page'}
        title={saveFailed ? 'Could not save bookmark in browser storage.' : undefined}
        onClick={onBookmarkClick}
      >
        <svg
          className="bookmark-icon"
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
        </svg>
        <span data-bookmark-label>{active ? 'Bookmarked' : 'Bookmark'}</span>
      </button>

      {noteOpen && (
        <div role="dialog" aria-label="Bookmark note" className="bookmark-note-prompt">
          <div className="bookmark-note-prompt-header">
            <strong>Add an optional note</strong>
            <button
              type="button"
              className="btn-subtle bookmark-note-prompt-close"
              aria-label="Close note prompt"
              title="Close"
              onClick={() => closeNotePrompt(true)}
            >
              ✕
            </button>
          </div>
          <div className="bookmark-note-editor">
            <label className="bookmark-note-prompt-label" htmlFor={noteInputId}>
              Bookmark note (optional)
            </label>
            <textarea
              id={noteInputId}
              ref={textareaRef}
              placeholder="Add a reflection or study note…"
              maxLength={MAX_BOOKMARK_NOTE_LENGTH}
              rows={3}
              value={draftNote}
              onChange={(event) => setDraftNote(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  saveNote();
                }
              }}
            />
            {noteError && (
              <p className="status bookmark-note-prompt-error" role="alert">
                {noteError}
              </p>
            )}
            <div className="note-actions">
              <button type="button" className="btn-subtle primary" onClick={saveNote}>
                Save note
              </button>
              <button type="button" className="btn-subtle" onClick={() => closeNotePrompt(true)}>
                Skip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

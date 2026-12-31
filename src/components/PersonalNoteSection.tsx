import { useEffect, useId, useRef, useState } from 'react';
import { MAX_PERSONAL_NOTE_LENGTH } from '../lib/personalNotes.ts';
import type { BookmarkKind } from '../lib/bookmarks.ts';
import { usePersonalNotes } from '../lib/usePersonalNotes.ts';

interface PersonalNoteSectionProps {
  kind: BookmarkKind;
  slug: string;
  title: string;
  href: string;
  section?: string;
}

function formatUpdated(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PersonalNoteSection({
  kind,
  slug,
  title,
  href,
  section,
}: PersonalNoteSectionProps) {
  const { getNote, upsert, remove } = usePersonalNotes();
  const note = getNote(kind, slug);
  const headingId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setEditing(false);
    setDraft('');
    setConfirmDelete(false);
    setError(null);
  }, [kind, slug]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const openEditor = () => {
    setDraft(note?.text ?? '');
    setConfirmDelete(false);
    setError(null);
    setEditing(true);
  };

  const save = () => {
    const ok = upsert({
      kind,
      slug,
      title,
      href,
      ...(section ? { section } : {}),
      text: draft,
    });
    if (!ok) {
      setError('Could not save note. Check that the text is not empty and storage is available.');
      return;
    }
    setEditing(false);
    setDraft('');
    setError(null);
  };

  const disarmDelete = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setConfirmDelete(false);
  };

  const onDelete = () => {
    if (!note) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      timerRef.current = window.setTimeout(disarmDelete, 4000);
      return;
    }
    disarmDelete();
    const ok = remove(note.id);
    if (!ok) {
      setError('Could not delete note in browser storage.');
      return;
    }
    setError(null);
  };

  return (
    <section className="personal-note-section" aria-labelledby={headingId}>
      <div className="personal-note-head">
        <h2 id={headingId}>Personal note</h2>
        {note && !editing && <span className="meta">Updated {formatUpdated(note.updatedAt)}</span>}
      </div>

      {editing ? (
        <div
          className="personal-note-editor"
          role="group"
          aria-label={`Editor for personal note on ${title}`}
        >
          <label className="visually-hidden" htmlFor={`${headingId}-input`}>
            Personal note text
          </label>
          <textarea
            id={`${headingId}-input`}
            rows={5}
            maxLength={MAX_PERSONAL_NOTE_LENGTH}
            placeholder={`Write your own reflection on ${title}…`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="personal-note-editor-bar">
            <span className="meta">
              {draft.trim().length}/{MAX_PERSONAL_NOTE_LENGTH} characters · plain text
            </span>
            <div className="note-actions">
              <button
                type="button"
                className="btn-subtle primary"
                disabled={draft.trim().length === 0}
                onClick={save}
              >
                Save note
              </button>
              <button
                type="button"
                className="btn-subtle"
                onClick={() => {
                  setEditing(false);
                  setDraft('');
                  setError(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : note ? (
        <>
          <p className="personal-note-text">{note.text}</p>
          <div className="note-actions">
            <button type="button" className="btn-subtle" onClick={openEditor}>
              Edit note
            </button>
            <button
              type="button"
              className={confirmDelete ? 'btn-subtle btn-danger' : 'btn-subtle'}
              onClick={onDelete}
            >
              {confirmDelete ? 'Confirm delete' : 'Delete note'}
            </button>
          </div>
        </>
      ) : (
        <div className="personal-note-empty">
          <p className="meta">No personal note on this page yet.</p>
          <button type="button" className="btn-subtle" onClick={openEditor}>
            Add personal note
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="note-error">
          {error}
        </p>
      )}
      <p className="personal-note-hint">
        Kept only in this browser and never uploaded. Use “Back up or restore data” in the header to
        save a copy.
      </p>
    </section>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { MAX_PERSONAL_NOTE_LENGTH } from '../../lib/personalNotes.ts';
import { withBase } from '../../lib/paths.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { usePersonalNotes } from '../../lib/usePersonalNotes.ts';

const BASE = import.meta.env.BASE_URL;

function formatDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function toRouterPath(rawHref: string): string {
  const basePrefix = BASE.endsWith('/') ? BASE.slice(0, -1) : BASE;
  if (basePrefix && rawHref.startsWith(`${basePrefix}/`)) return rawHref.slice(basePrefix.length);
  return rawHref.startsWith('/') ? rawHref : withBase(rawHref, '/');
}

export function NotesPage() {
  useDocumentTitle('My notes');
  const { entries, clear, upsert, remove } = usePersonalNotes();
  const [search, setSearch] = useState('');
  const [clearArmed, setClearArmed] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const timerRef = useRef<number | null>(null);

  const resetClear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setClearArmed(false);
  }, []);

  useEffect(() => {
    resetClear();
  }, [entries, resetClear]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  useEffect(() => {
    if (!editingId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setEditingId(null);
      setDraft('');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingId]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return entries;
    return entries.filter(
      (note) =>
        note.title.toLowerCase().includes(query) ||
        note.text.toLowerCase().includes(query) ||
        (note.section?.toLowerCase().includes(query) ?? false)
    );
  }, [entries, search]);

  const onClear = () => {
    if (!clearArmed) {
      setClearArmed(true);
      timerRef.current = window.setTimeout(resetClear, 4000);
      return;
    }
    if (!clear()) {
      setStatusMessage('Could not clear personal notes in browser storage.');
    } else {
      setStatusMessage(null);
      setEditingId(null);
    }
    resetClear();
  };

  const targetNote = editingId ? entries.find((note) => note.id === editingId) : undefined;
  const saveEditing = () => {
    if (!targetNote) return;
    const ok = upsert({
      kind: targetNote.kind,
      slug: targetNote.slug,
      title: targetNote.title,
      href: targetNote.href,
      ...(targetNote.section ? { section: targetNote.section } : {}),
      text: draft,
    });
    if (!ok) {
      setStatusMessage(
        `Could not save note. Notes must be non-empty and at most ${MAX_PERSONAL_NOTE_LENGTH} characters.`
      );
      return;
    }
    setEditingId(null);
    setDraft('');
    setStatusMessage(null);
  };

  const count = entries.length;
  const statusText =
    statusMessage ?? `${count} personal ${count === 1 ? 'note' : 'notes'} saved on this device.`;

  return (
    <>
      <div className="crumbs">
        <Link to="/">Contents</Link> › My notes
      </div>
      <h1>My notes</h1>
      <p className="lede">
        Personal notes you write on messages and resources, stored only in this browser. Use the
        header icon to export or import backups.
      </p>

      <div className="bookmarks-toolbar">
        <p className="status" id="notes-status" aria-live="polite">
          {statusText}
        </p>
        <button
          type="button"
          className={clearArmed ? 'btn-subtle btn-danger' : 'btn-subtle'}
          id="notes-clear"
          hidden={count === 0}
          onClick={onClear}
        >
          {clearArmed ? 'Confirm clear' : 'Clear all'}
        </button>
      </div>

      {count > 0 && (
        <div className="bookmark-controls">
          <input
            type="search"
            className="bookmark-search"
            placeholder="Search note text or page title…"
            aria-label="Search personal notes"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      )}

      {count === 0 ? (
        <p className="status">
          No personal notes yet. Open any message or resource to add one, or{' '}
          <Link to="/">browse contents</Link>.
        </p>
      ) : filtered.length === 0 ? (
        <p className="status">No personal notes match your search.</p>
      ) : (
        <div id="notes-list">
          {filtered.map((note) => {
            const isEditing = editingId === note.id;
            const meta = [
              note.section || (note.kind === 'resource' ? 'Downloads & Resources' : null),
              `Updated ${formatDate(note.updatedAt)}`,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <article className="note-card" key={note.id} data-note-id={note.id}>
                <h2>
                  <Link to={toRouterPath(note.href)}>{note.title}</Link>
                </h2>
                <p className="meta">{meta}</p>
                {isEditing ? (
                  <div className="bookmark-note-editor">
                    <label className="visually-hidden" htmlFor={`note-${note.id}`}>
                      Personal note text for {note.title}
                    </label>
                    <textarea
                      id={`note-${note.id}`}
                      rows={4}
                      maxLength={MAX_PERSONAL_NOTE_LENGTH}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                    />
                    <div className="note-actions">
                      <button type="button" className="btn-subtle primary" onClick={saveEditing}>
                        Save note
                      </button>
                      <button
                        type="button"
                        className="btn-subtle"
                        onClick={() => {
                          setEditingId(null);
                          setDraft('');
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="personal-note-text">{note.text}</p>
                    <div className="note-actions">
                      <button
                        type="button"
                        className="btn-subtle"
                        onClick={() => {
                          setEditingId(note.id);
                          setDraft(note.text);
                          setStatusMessage(null);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn-subtle"
                        aria-label={`Delete note for ${note.title}`}
                        onClick={() => {
                          if (!remove(note.id)) {
                            setStatusMessage('Could not delete note in browser storage.');
                          } else {
                            setStatusMessage(null);
                          }
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

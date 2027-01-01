import { isSafeRelativeHref, type BookmarkKind, type StorageLike } from './bookmarks.ts';

export const PERSONAL_NOTES_STORAGE_KEY = 'bot-personal-notes';
export const PERSONAL_NOTES_CHANGED_EVENT = 'bot:personal-notes-changed';
export const MAX_PERSONAL_NOTE_LENGTH = 4000;

/**
 * A page-level note written by the reader. There is at most one note per
 * message or resource, identified by `${kind}:${slug}`.
 */
export interface PersonalNote {
  id: string;
  kind: BookmarkKind;
  slug: string;
  title: string;
  href: string;
  section?: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export type PersonalNoteDraft = Pick<PersonalNote, 'kind' | 'slug' | 'title' | 'href' | 'text'> &
  Partial<Pick<PersonalNote, 'section'>>;

export function personalNoteId(kind: BookmarkKind, slug: string): string {
  return `${kind}:${slug}`;
}

function isIsoDateString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Date.parse(value));
}

export function parsePersonalNote(value: unknown): PersonalNote | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (item.kind !== 'page' && item.kind !== 'resource') return null;
  if (typeof item.slug !== 'string' || !item.slug.trim()) return null;
  if (typeof item.title !== 'string' || !item.title.trim()) return null;
  if (typeof item.href !== 'string' || !isSafeRelativeHref(item.href)) return null;
  if (typeof item.text !== 'string') return null;
  const text = item.text.trim();
  if (!text || text.length > MAX_PERSONAL_NOTE_LENGTH) return null;
  if (!isIsoDateString(item.createdAt) || !isIsoDateString(item.updatedAt)) return null;
  if (item.section !== undefined && typeof item.section !== 'string') return null;

  const kind = item.kind;
  const slug = item.slug.trim();
  return {
    id: personalNoteId(kind, slug),
    kind,
    slug,
    title: item.title.trim(),
    href: item.href,
    text,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    ...(typeof item.section === 'string' && item.section ? { section: item.section } : {}),
  };
}

function compareNewestUpdated(a: PersonalNote, b: PersonalNote): number {
  const diff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  return diff !== 0 ? diff : b.updatedAt.localeCompare(a.updatedAt);
}

function normalizePersonalNotes(items: unknown[]): PersonalNote[] {
  const byId = new Map<string, PersonalNote>();
  for (const candidate of items) {
    const note = parsePersonalNote(candidate);
    if (!note) continue;
    const existing = byId.get(note.id);
    if (!existing || compareNewestUpdated(note, existing) < 0) {
      byId.set(note.id, note);
    }
  }
  return Array.from(byId.values()).sort(compareNewestUpdated);
}

export function parsePersonalNotes(raw: string | null): PersonalNote[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return normalizePersonalNotes(parsed);
}

export type StoredPersonalNotesRead =
  | { ok: true; value: PersonalNote[] }
  | { ok: false; reason: 'unavailable' | 'corrupt' };

export function readPersonalNotesStorage(
  storage: StorageLike | null | undefined
): StoredPersonalNotesRead {
  if (!storage) return { ok: false, reason: 'unavailable' };
  let raw: string | null;
  try {
    raw = storage.getItem(PERSONAL_NOTES_STORAGE_KEY);
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  if (raw === null || raw.trim() === '') return { ok: true, value: [] };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { ok: false, reason: 'corrupt' };
    return { ok: true, value: normalizePersonalNotes(parsed) };
  } catch {
    return { ok: false, reason: 'corrupt' };
  }
}

export function loadPersonalNotes(storage: StorageLike | null | undefined): PersonalNote[] {
  if (!storage) return [];
  try {
    return parsePersonalNotes(storage.getItem(PERSONAL_NOTES_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function savePersonalNotes(
  storage: StorageLike | null | undefined,
  notes: PersonalNote[]
): boolean {
  if (!storage) return false;
  try {
    if (notes.length === 0) {
      storage.removeItem(PERSONAL_NOTES_STORAGE_KEY);
    } else {
      storage.setItem(PERSONAL_NOTES_STORAGE_KEY, JSON.stringify(notes));
    }
    return true;
  } catch {
    return false;
  }
}

export function getPersonalNote(
  notes: readonly PersonalNote[],
  kind: BookmarkKind,
  slug: string
): PersonalNote | undefined {
  const id = personalNoteId(kind, slug);
  return notes.find((note) => note.id === id);
}

/**
 * Creates or replaces the note for a page. Empty or over-long text is rejected
 * by returning the list unchanged with the same reference or a copy.
 */
export function upsertPersonalNote(
  notes: readonly PersonalNote[],
  input: PersonalNoteDraft,
  now = new Date().toISOString()
): PersonalNote[] {
  const text = input.text.trim();
  if (!text || text.length > MAX_PERSONAL_NOTE_LENGTH) return [...notes];

  const id = personalNoteId(input.kind, input.slug);
  const existing = notes.find((note) => note.id === id);
  const next: PersonalNote = {
    id,
    kind: input.kind,
    slug: input.slug.trim(),
    title: input.title.trim(),
    href: input.href,
    text,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    ...(input.section
      ? { section: input.section }
      : existing?.section
        ? { section: existing.section }
        : {}),
  };
  return [next, ...notes.filter((note) => note.id !== id)].sort(compareNewestUpdated);
}

export function removePersonalNote(notes: readonly PersonalNote[], id: string): PersonalNote[] {
  return notes.filter((note) => note.id !== id);
}

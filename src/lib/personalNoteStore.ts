import {
  MAX_PERSONAL_NOTE_LENGTH,
  PERSONAL_NOTES_CHANGED_EVENT,
  PERSONAL_NOTES_STORAGE_KEY,
  loadPersonalNotes,
  readPersonalNotesStorage,
  removePersonalNote,
  savePersonalNotes,
  upsertPersonalNote,
  type PersonalNote,
  type PersonalNoteDraft,
} from './personalNotes.ts';

const EMPTY: PersonalNote[] = [];

let snapshot: PersonalNote[] = EMPTY;
let snapshotRaw: string | null = null;
let initialized = false;
let listening = false;
const listeners = new Set<() => void>();

export function getPersonalNoteStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readRaw(): string | null {
  const storage = getPersonalNoteStorage();
  if (!storage) return null;
  try {
    return storage.getItem(PERSONAL_NOTES_STORAGE_KEY);
  } catch {
    return null;
  }
}

function refresh(force = false): void {
  const raw = readRaw();
  if (!force && initialized && raw === snapshotRaw) return;
  initialized = true;
  snapshotRaw = raw;
  snapshot = loadPersonalNotes(getPersonalNoteStorage());
  for (const listener of listeners) listener();
}

function startListening(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener(PERSONAL_NOTES_CHANGED_EVENT, () => refresh(true));
  window.addEventListener('pageshow', () => refresh(true));
  window.addEventListener('storage', (event) => {
    if (event.key === PERSONAL_NOTES_STORAGE_KEY || event.key === null) refresh(true);
  });
}

export function subscribePersonalNotes(listener: () => void): () => void {
  startListening();
  listeners.add(listener);
  if (listeners.size === 1) refresh(true);
  return () => {
    listeners.delete(listener);
  };
}

export function getPersonalNotesSnapshot(): PersonalNote[] {
  if (!initialized) {
    const raw = readRaw();
    initialized = true;
    snapshotRaw = raw;
    snapshot = loadPersonalNotes(getPersonalNoteStorage());
  }
  return snapshot;
}

export function getPersonalNotesServerSnapshot(): PersonalNote[] {
  return EMPTY;
}

export function notifyPersonalNotesChanged(): void {
  refresh(true);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PERSONAL_NOTES_CHANGED_EVENT));
  }
}

export function upsertPersonalNoteEntry(input: PersonalNoteDraft): boolean {
  const text = input.text.trim();
  if (!text || text.length > MAX_PERSONAL_NOTE_LENGTH) return false;
  const storage = getPersonalNoteStorage();
  const read = readPersonalNotesStorage(storage);
  if (!read.ok) return false;
  const entries = upsertPersonalNote(read.value, input);
  const ok = savePersonalNotes(storage, entries);
  if (ok) notifyPersonalNotesChanged();
  return ok;
}

export function removePersonalNoteEntry(id: string): boolean {
  const storage = getPersonalNoteStorage();
  const read = readPersonalNotesStorage(storage);
  if (!read.ok) return false;
  const ok = savePersonalNotes(storage, removePersonalNote(read.value, id));
  if (ok) notifyPersonalNotesChanged();
  return ok;
}

export function clearPersonalNotesEntries(): boolean {
  const ok = savePersonalNotes(getPersonalNoteStorage(), []);
  if (ok) notifyPersonalNotesChanged();
  return ok;
}

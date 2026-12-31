import { useMemo, useSyncExternalStore } from 'react';
import {
  clearPersonalNotesEntries,
  getPersonalNotesServerSnapshot,
  getPersonalNotesSnapshot,
  removePersonalNoteEntry,
  subscribePersonalNotes,
  upsertPersonalNoteEntry,
} from './personalNoteStore.ts';
import { getPersonalNote, type PersonalNote, type PersonalNoteDraft } from './personalNotes.ts';
import type { BookmarkKind } from './bookmarks.ts';

export interface PersonalNotesValue {
  entries: PersonalNote[];
  getNote: (kind: BookmarkKind, slug: string) => PersonalNote | undefined;
  upsert: (input: PersonalNoteDraft) => boolean;
  remove: (id: string) => boolean;
  clear: () => boolean;
}

export function usePersonalNotes(): PersonalNotesValue {
  const entries = useSyncExternalStore(
    subscribePersonalNotes,
    getPersonalNotesSnapshot,
    getPersonalNotesServerSnapshot
  );

  return useMemo(
    () => ({
      entries,
      getNote: (kind, slug) => getPersonalNote(entries, kind, slug),
      upsert: upsertPersonalNoteEntry,
      remove: removePersonalNoteEntry,
      clear: clearPersonalNotesEntries,
    }),
    [entries]
  );
}

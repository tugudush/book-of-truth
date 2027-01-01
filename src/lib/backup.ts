import {
  DATA_CATEGORIES,
  THEME_STORAGE_KEY,
  notifyAppDataUpdated,
  type DataCategory,
} from './appData.ts';
import {
  bookmarkKey,
  parseBookmarkEntry,
  readBookmarksStorage,
  saveBookmarks,
  type BookmarkEntry,
  type StorageLike,
} from './bookmarks.ts';
import {
  clearLastReading,
  parseLastReading,
  readLastReadingStorage,
  saveLastReading,
  type LastReadingEntry,
} from './lastReading.ts';
import {
  parsePersonalNote,
  readPersonalNotesStorage,
  savePersonalNotes,
  type PersonalNote,
} from './personalNotes.ts';
import { isMossModelKey, type MossModelKey } from './tts/moss/settings.ts';
import {
  TTS_AUTO_NEXT_KEY,
  TTS_ENGINE_KEY,
  TTS_MOSS_MODEL_KEY,
  TTS_MOSS_VOICE_KEY,
  TTS_RATE_KEY,
  TTS_VOICE_KEY,
  isSpeechEngineKind,
} from './tts/settings.ts';
import { MAX_SPEECH_RATE, MIN_SPEECH_RATE, type SpeechEngineKind } from './tts/types.ts';

export const BACKUP_FORMAT = 'book-of-truth-backup';
export const BACKUP_SCHEMA_VERSION = 1;

export type ThemeMode = 'light' | 'dark';

export interface BackupSpeechSettings {
  engine: SpeechEngineKind | null;
  voiceUri: string | null;
  rate: number | null;
  autoNext: boolean | null;
  mossVoice: string | null;
  mossModel: MossModelKey | null;
}

export interface BackupData {
  bookmarks: BookmarkEntry[];
  personalNotes: PersonalNote[];
  lastReading: LastReadingEntry | null;
  speech: BackupSpeechSettings;
  theme: ThemeMode | null;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  data: BackupData;
}

export type ParseBackupResult =
  | { ok: true; backup: BackupFile; warnings: string[] }
  | { ok: false; error: string };

export type CreateBackupResult = { ok: true; backup: BackupFile } | { ok: false; error: string };

export type ImportMode = 'merge' | 'replace';

export interface ImportFailure {
  category: DataCategory;
  operation: 'write' | 'remove';
}

export interface ImportResult {
  addedBookmarks: number;
  addedPersonalNotes: number;
  failures: ImportFailure[];
}

type RawRecord = Record<string, unknown>;
type FieldResult<T> = { ok: true; value: T } | { ok: false; error: string };

const DEFAULT_SPEECH: BackupSpeechSettings = {
  engine: null,
  voiceUri: null,
  rate: null,
  autoNext: null,
  mossVoice: null,
  mossModel: null,
};

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function defaultLocalStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readKey(storage: StorageLike | null, key: string, strict = false): string | null {
  if (!storage) throw new Error('Storage unavailable');
  try {
    return storage.getItem(key);
  } catch (error) {
    if (strict) throw error;
    return null;
  }
}

function writeKey(storage: StorageLike | null, key: string, value: string | null): boolean {
  if (!storage) return false;
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function toOptionalText(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Reads every category strictly enough that blocked storage or corrupt saved
 * lists cannot silently produce an empty backup file.
 */
export function createBackup(
  local: StorageLike | null = defaultLocalStorage(),
  now: Date = new Date()
): CreateBackupResult {
  const bookmarks = readBookmarksStorage(local);
  const personalNotes = readPersonalNotesStorage(local);
  const lastReading = readLastReadingStorage(local);

  const unreadable: DataCategory[] = [];
  if (!bookmarks.ok) unreadable.push('bookmarks');
  if (!personalNotes.ok) unreadable.push('personalNotes');
  if (!lastReading.ok) unreadable.push('lastReading');

  try {
    if (!local) throw new Error('Storage unavailable');
    const engineRaw = readKey(local, TTS_ENGINE_KEY, true);
    const voiceRaw = readKey(local, TTS_VOICE_KEY, true);
    const rateRaw = readKey(local, TTS_RATE_KEY, true);
    const autoNextRaw = readKey(local, TTS_AUTO_NEXT_KEY, true);
    const mossVoiceRaw = readKey(local, TTS_MOSS_VOICE_KEY, true);
    const mossModelRaw = readKey(local, TTS_MOSS_MODEL_KEY, true);
    const themeRaw = readKey(local, THEME_STORAGE_KEY, true);
    const rateNumber = rateRaw === null ? null : Number(rateRaw);

    if (unreadable.length > 0) {
      return {
        ok: false,
        error: `Could not create an export because saved data could not be read: ${unreadable.join(
          ', '
        )}. Your browser data has not been changed. Check site-data permissions or restore/clear the affected data, then try again.`,
      };
    }

    return {
      ok: true,
      backup: {
        format: BACKUP_FORMAT,
        version: BACKUP_SCHEMA_VERSION,
        exportedAt: now.toISOString(),
        data: {
          bookmarks: bookmarks.ok ? bookmarks.value : [],
          personalNotes: personalNotes.ok ? personalNotes.value : [],
          lastReading: lastReading.ok ? lastReading.value : null,
          speech: {
            engine: isSpeechEngineKind(engineRaw) ? engineRaw : null,
            voiceUri: toOptionalText(voiceRaw),
            rate:
              rateNumber !== null &&
              Number.isFinite(rateNumber) &&
              rateNumber >= MIN_SPEECH_RATE &&
              rateNumber <= MAX_SPEECH_RATE
                ? rateNumber
                : null,
            autoNext: autoNextRaw === 'on' ? true : autoNextRaw === 'off' ? false : null,
            mossVoice: toOptionalText(mossVoiceRaw),
            mossModel: isMossModelKey(mossModelRaw) ? mossModelRaw : null,
          },
          theme: themeRaw === 'light' || themeRaw === 'dark' ? themeRaw : null,
        },
      },
    };
  } catch {
    return {
      ok: false,
      error:
        'Browser storage could not be read completely, so no backup file was created. Your data has not been changed; allow site storage (or leave private browsing) and try again.',
    };
  }
}

export function serializeBackup(backup: BackupFile): string {
  return `${JSON.stringify(backup, null, 2)}\n`;
}

export function backupFileName(date: Date = new Date()): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `book-of-truth-backup-${year}-${month}-${day}.json`;
}

function compareSavedAtDesc(a: BookmarkEntry, b: BookmarkEntry): number {
  return Date.parse(b.savedAt) - Date.parse(a.savedAt) || b.savedAt.localeCompare(a.savedAt);
}

function validateBookmarks(raw: unknown, warnings: string[]): FieldResult<BookmarkEntry[]> {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'The backup file is damaged: "bookmarks" must be a list.' };
  }
  const seen = new Set<string>();
  const result: BookmarkEntry[] = [];
  let invalid = 0;
  let duplicates = 0;
  for (const item of raw) {
    const entry = parseBookmarkEntry(item);
    if (!entry) {
      invalid += 1;
      continue;
    }
    const key = bookmarkKey(entry.kind, entry.slug);
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    result.push(entry);
  }
  if (invalid > 0) {
    warnings.push(`${plural(invalid, 'invalid bookmark', 'invalid bookmarks')} skipped.`);
  }
  if (duplicates > 0) {
    warnings.push(`${plural(duplicates, 'duplicate bookmark', 'duplicate bookmarks')} skipped.`);
  }
  return { ok: true, value: result.sort(compareSavedAtDesc) };
}

function validatePersonalNotes(raw: unknown, warnings: string[]): FieldResult<PersonalNote[]> {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'The backup file is damaged: "personalNotes" must be a list.' };
  }
  const seen = new Set<string>();
  const result: PersonalNote[] = [];
  let invalid = 0;
  let duplicates = 0;
  for (const item of raw) {
    const note = parsePersonalNote(item);
    if (!note) {
      invalid += 1;
      continue;
    }
    if (seen.has(note.id)) {
      duplicates += 1;
      continue;
    }
    seen.add(note.id);
    result.push(note);
  }
  if (invalid > 0) {
    warnings.push(`${plural(invalid, 'invalid personal note', 'invalid personal notes')} skipped.`);
  }
  if (duplicates > 0) {
    warnings.push(
      `${plural(duplicates, 'duplicate personal note', 'duplicate personal notes')} skipped.`
    );
  }
  return { ok: true, value: result };
}

function validateLastReading(raw: unknown, warnings: string[]): LastReadingEntry | null {
  if (raw === undefined || raw === null) return null;
  const entry = parseLastReading(JSON.stringify(raw));
  if (!entry) warnings.push('Invalid reading position in backup ignored.');
  return entry;
}

function optionalTrimmedString(raw: unknown, label: string, warnings: string[]): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string' || !raw.trim()) {
    warnings.push(`Invalid ${label} setting in backup ignored.`);
    return null;
  }
  return raw.trim();
}

function validateSpeech(raw: unknown, warnings: string[]): FieldResult<BackupSpeechSettings> {
  if (raw === undefined || raw === null) return { ok: true, value: { ...DEFAULT_SPEECH } };
  if (!isRecord(raw)) {
    return { ok: false, error: 'The backup file is damaged: "speech" must be an object.' };
  }

  let engine: SpeechEngineKind | null = null;
  if (raw.engine !== undefined && raw.engine !== null) {
    if (isSpeechEngineKind(raw.engine)) engine = raw.engine;
    else warnings.push('Invalid read-aloud engine setting in backup ignored.');
  }

  let rate: number | null = null;
  if (raw.rate !== undefined && raw.rate !== null) {
    if (
      typeof raw.rate === 'number' &&
      Number.isFinite(raw.rate) &&
      raw.rate >= MIN_SPEECH_RATE &&
      raw.rate <= MAX_SPEECH_RATE
    ) {
      rate = raw.rate;
    } else {
      warnings.push('Invalid read-aloud rate setting in backup ignored.');
    }
  }

  let autoNext: boolean | null = null;
  if (raw.autoNext !== undefined && raw.autoNext !== null) {
    if (typeof raw.autoNext === 'boolean') autoNext = raw.autoNext;
    else warnings.push('Invalid auto-continue setting in backup ignored.');
  }

  let mossModel: MossModelKey | null = null;
  if (raw.mossModel !== undefined && raw.mossModel !== null) {
    if (isMossModelKey(raw.mossModel)) mossModel = raw.mossModel;
    else warnings.push('Invalid MOSS model setting in backup ignored.');
  }

  return {
    ok: true,
    value: {
      engine,
      voiceUri: optionalTrimmedString(raw.voiceUri, 'voice', warnings),
      rate,
      autoNext,
      mossVoice: optionalTrimmedString(raw.mossVoice, 'MOSS voice', warnings),
      mossModel,
    },
  };
}

function validateTheme(raw: unknown, warnings: string[]): FieldResult<ThemeMode | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (raw === 'light' || raw === 'dark') return { ok: true, value: raw };
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: 'The backup file is damaged: "theme" must be "light", "dark", or null.',
    };
  }
  warnings.push('Invalid appearance preference in backup ignored.');
  return { ok: true, value: null };
}

export function parseBackup(raw: unknown): ParseBackupResult {
  if (!isRecord(raw)) {
    return { ok: false, error: 'The selected file does not contain a Book of Truth backup.' };
  }
  if (raw.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'The selected file is not a Book of Truth backup.' };
  }
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) {
    return { ok: false, error: 'The backup file is missing a valid schema version.' };
  }
  if (raw.version > BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `This backup uses schema version ${raw.version}, which is newer than the version this app supports (${BACKUP_SCHEMA_VERSION}).`,
    };
  }
  if (!isRecord(raw.data)) {
    return { ok: false, error: 'The backup file is damaged: the data section is missing.' };
  }
  const dataSection = raw.data;
  const missingFields = DATA_CATEGORIES.filter((field) => !(field in dataSection));
  if (missingFields.length > 0) {
    return {
      ok: false,
      error: `The backup file is incomplete (missing ${missingFields
        .map((field) => `"${field}"`)
        .join(', ')}). No existing data will be changed.`,
    };
  }

  const warnings: string[] = [];
  const bookmarks = validateBookmarks(raw.data.bookmarks, warnings);
  if (!bookmarks.ok) return { ok: false, error: bookmarks.error };
  const personalNotes = validatePersonalNotes(raw.data.personalNotes, warnings);
  if (!personalNotes.ok) return { ok: false, error: personalNotes.error };
  const speech = validateSpeech(raw.data.speech, warnings);
  if (!speech.ok) return { ok: false, error: speech.error };
  const theme = validateTheme(raw.data.theme, warnings);
  if (!theme.ok) return { ok: false, error: theme.error };

  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: BACKUP_SCHEMA_VERSION,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
      data: {
        bookmarks: bookmarks.value,
        personalNotes: personalNotes.value,
        lastReading: validateLastReading(raw.data.lastReading, warnings),
        speech: speech.value,
        theme: theme.value,
      },
    },
    warnings,
  };
}

export function parseBackupText(text: string): ParseBackupResult {
  if (text.trim().length === 0) return { ok: false, error: 'The selected file is empty.' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: 'The selected file is not valid JSON. It may be truncated or damaged.',
    };
  }
  return parseBackup(raw);
}

export function summarizeSpeech(data: BackupData): number {
  return Object.values(data.speech).filter((value) => value !== null).length;
}

function recordFailure(
  failures: ImportFailure[],
  category: DataCategory,
  ok: boolean,
  operation: ImportFailure['operation']
): void {
  if (ok) return;
  if (!failures.some((f) => f.category === category && f.operation === operation)) {
    failures.push({ category, operation });
  }
}

const SPEECH_FIELD_KEYS: Record<keyof BackupSpeechSettings, string> = {
  engine: TTS_ENGINE_KEY,
  voiceUri: TTS_VOICE_KEY,
  rate: TTS_RATE_KEY,
  autoNext: TTS_AUTO_NEXT_KEY,
  mossVoice: TTS_MOSS_VOICE_KEY,
  mossModel: TTS_MOSS_MODEL_KEY,
};

function serializeSpeechField(field: keyof BackupSpeechSettings, value: unknown): string | null {
  if (value === null) return null;
  if (field === 'autoNext') return value ? 'on' : 'off';
  return String(value);
}

export function applyBackupImport(
  data: BackupData,
  categories: readonly DataCategory[],
  mode: ImportMode,
  local: StorageLike | null = defaultLocalStorage()
): ImportResult {
  const selected = DATA_CATEGORIES.filter((category) => categories.includes(category));
  const selectedSet = new Set<DataCategory>(selected);
  const failures: ImportFailure[] = [];
  let addedBookmarks = 0;
  let addedPersonalNotes = 0;

  if (selectedSet.has('bookmarks')) {
    if (mode === 'replace') {
      recordFailure(failures, 'bookmarks', saveBookmarks(local, data.bookmarks), 'write');
    } else {
      const existingResult = readBookmarksStorage(local);
      if (!existingResult.ok) {
        recordFailure(failures, 'bookmarks', false, 'write');
      } else {
        const existing = existingResult.value;
        const existingKeys = new Set(existing.map((e) => bookmarkKey(e.kind, e.slug)));
        const additions = data.bookmarks.filter(
          (entry) => !existingKeys.has(bookmarkKey(entry.kind, entry.slug))
        );
        if (additions.length > 0) {
          const merged = [...existing, ...additions].sort(compareSavedAtDesc);
          const ok = saveBookmarks(local, merged);
          recordFailure(failures, 'bookmarks', ok, 'write');
          if (ok) addedBookmarks = additions.length;
        }
      }
    }
  }

  if (selectedSet.has('personalNotes')) {
    if (mode === 'replace') {
      recordFailure(
        failures,
        'personalNotes',
        savePersonalNotes(local, data.personalNotes),
        data.personalNotes.length === 0 ? 'remove' : 'write'
      );
    } else {
      const currentResult = readPersonalNotesStorage(local);
      if (!currentResult.ok) {
        recordFailure(failures, 'personalNotes', false, 'write');
      } else {
        const byId = new Map(currentResult.value.map((note) => [note.id, note]));
        let pendingAdded = 0;
        let changed = false;
        for (const note of data.personalNotes) {
          const current = byId.get(note.id);
          if (!current) {
            byId.set(note.id, note);
            pendingAdded += 1;
            changed = true;
          } else if (Date.parse(note.updatedAt) > Date.parse(current.updatedAt)) {
            byId.set(note.id, note);
            changed = true;
          }
        }
        if (changed) {
          const ok = savePersonalNotes(local, [...byId.values()]);
          recordFailure(failures, 'personalNotes', ok, 'write');
          if (ok) addedPersonalNotes = pendingAdded;
        }
      }
    }
  }

  if (selectedSet.has('lastReading')) {
    if (mode === 'replace') {
      const ok = data.lastReading
        ? saveLastReading(local, data.lastReading)
        : clearLastReading(local);
      recordFailure(failures, 'lastReading', ok, data.lastReading ? 'write' : 'remove');
    } else {
      const currentReading = readLastReadingStorage(local);
      if (!currentReading.ok) {
        if (data.lastReading) recordFailure(failures, 'lastReading', false, 'write');
      } else if (data.lastReading && !currentReading.value) {
        recordFailure(failures, 'lastReading', saveLastReading(local, data.lastReading), 'write');
      }
    }
  }

  if (selectedSet.has('speech') && local) {
    const fields = Object.keys(SPEECH_FIELD_KEYS) as (keyof BackupSpeechSettings)[];
    for (const field of fields) {
      const incoming = data.speech[field];
      const key = SPEECH_FIELD_KEYS[field];
      if (mode === 'merge') {
        if (incoming !== null && readKey(local, key) === null) {
          recordFailure(
            failures,
            'speech',
            writeKey(local, key, serializeSpeechField(field, incoming)),
            'write'
          );
        }
      } else {
        const ok = writeKey(local, key, serializeSpeechField(field, incoming));
        recordFailure(failures, 'speech', ok, incoming === null ? 'remove' : 'write');
      }
    }
  } else if (selectedSet.has('speech')) {
    failures.push({ category: 'speech', operation: 'write' });
  }

  if (selectedSet.has('theme')) {
    if (mode === 'merge') {
      if (data.theme !== null && readKey(local, THEME_STORAGE_KEY) === null) {
        recordFailure(failures, 'theme', writeKey(local, THEME_STORAGE_KEY, data.theme), 'write');
      }
    } else {
      recordFailure(
        failures,
        'theme',
        writeKey(local, THEME_STORAGE_KEY, data.theme),
        data.theme === null ? 'remove' : 'write'
      );
    }
  }

  if (selected.length > 0) notifyAppDataUpdated(selected);
  return { addedBookmarks, addedPersonalNotes, failures };
}

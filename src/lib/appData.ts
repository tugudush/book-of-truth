import {
  BOOKMARKS_CHANGED_EVENT,
  BOOKMARKS_STORAGE_KEY,
  loadBookmarks,
  type StorageLike,
} from './bookmarks.ts';
import {
  PERSONAL_NOTES_CHANGED_EVENT,
  PERSONAL_NOTES_STORAGE_KEY,
  loadPersonalNotes,
} from './personalNotes.ts';
import {
  LAST_READING_CHANGED_EVENT,
  LAST_READING_STORAGE_KEY,
  loadLastReading,
} from './lastReading.ts';
import {
  TTS_AUTO_NEXT_KEY,
  TTS_ENGINE_KEY,
  TTS_MOSS_KEY,
  TTS_MOSS_MODEL_KEY,
  TTS_MOSS_VOICE_KEY,
  TTS_RATE_KEY,
  TTS_VOICE_KEY,
} from './tts/settings.ts';

export const THEME_STORAGE_KEY = 'bot-theme';
export const APP_STORAGE_PREFIX = 'bot-';
export const APP_DATA_CLEARED_EVENT = 'bot:app-data-cleared';
export const APP_DATA_UPDATED_EVENT = 'bot:app-data-updated';

export type DataCategory = 'bookmarks' | 'personalNotes' | 'lastReading' | 'speech' | 'theme';

export const DATA_CATEGORIES: readonly DataCategory[] = [
  'bookmarks',
  'personalNotes',
  'lastReading',
  'speech',
  'theme',
];

const CATEGORY_LOCAL_KEYS: Record<DataCategory, readonly string[]> = {
  bookmarks: [BOOKMARKS_STORAGE_KEY],
  personalNotes: [PERSONAL_NOTES_STORAGE_KEY],
  lastReading: [LAST_READING_STORAGE_KEY],
  speech: [
    TTS_ENGINE_KEY,
    TTS_VOICE_KEY,
    TTS_RATE_KEY,
    TTS_AUTO_NEXT_KEY,
    TTS_MOSS_VOICE_KEY,
    TTS_MOSS_MODEL_KEY,
    TTS_MOSS_KEY,
  ],
  theme: [THEME_STORAGE_KEY],
};

const SPEECH_SESSION_KEYS: readonly string[] = [TTS_MOSS_KEY];

export interface StorageTarget {
  local: Storage | StorageLike | null;
  session: (Storage | StorageLike) | null;
}

function defaultStorage(kind: 'local' | 'session'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function resolveTarget(target?: Partial<StorageTarget>): StorageTarget {
  return {
    local: target && 'local' in target ? (target.local ?? null) : defaultStorage('local'),
    session: target && 'session' in target ? (target.session ?? null) : defaultStorage('session'),
  };
}

export interface AppDataSummary {
  bookmarks: number;
  personalNotes: number;
  hasLastReading: boolean;
  hasSpeechSettings: boolean;
  hasTheme: boolean;
}

export function getAppDataSummary(target?: Partial<StorageTarget>): AppDataSummary {
  const { local, session } = resolveTarget(target);
  let bookmarks = 0;
  try {
    bookmarks = local ? loadBookmarks(local).length : 0;
  } catch {
    bookmarks = 0;
  }
  let personalNotes = 0;
  try {
    personalNotes = local ? loadPersonalNotes(local).length : 0;
  } catch {
    personalNotes = 0;
  }
  let hasLastReading = false;
  try {
    hasLastReading = local ? loadLastReading(local) !== null : false;
  } catch {
    hasLastReading = false;
  }
  const hasKey = (storage: Storage | StorageLike | null, key: string): boolean => {
    if (!storage) return false;
    try {
      return storage.getItem(key) !== null;
    } catch {
      return false;
    }
  };
  const hasSpeechSettings =
    CATEGORY_LOCAL_KEYS.speech.some((key) => hasKey(local, key)) ||
    SPEECH_SESSION_KEYS.some((key) => hasKey(session, key));
  return {
    bookmarks,
    personalNotes,
    hasLastReading,
    hasSpeechSettings,
    hasTheme: hasKey(local, THEME_STORAGE_KEY),
  };
}

export function clearAppData(
  selection: readonly DataCategory[] | 'all',
  target?: Partial<StorageTarget>
): { ok: boolean; cleared: DataCategory[] } {
  const { local, session } = resolveTarget(target);
  const categories = selection === 'all' ? [...DATA_CATEGORIES] : [...new Set(selection)];
  const localKeys = new Set<string>();
  const sessionKeys = new Set<string>();

  for (const category of categories) {
    for (const key of CATEGORY_LOCAL_KEYS[category]) localKeys.add(key);
    if (category === 'speech') {
      for (const key of SPEECH_SESSION_KEYS) sessionKeys.add(key);
    }
  }

  if (selection === 'all') {
    const collectPrefixed = (storage: Storage | null, prefix: string, into: Set<string>) => {
      if (!storage) return;
      try {
        for (let i = 0; i < storage.length; i += 1) {
          const key = storage.key(i);
          if (key && key.startsWith(prefix)) into.add(key);
        }
      } catch {
        // Enumeration can be blocked; fall back to the known keys above.
      }
    };
    collectPrefixed(local as Storage | null, APP_STORAGE_PREFIX, localKeys);
    collectPrefixed(session as Storage | null, 'bot-tts-', sessionKeys);
  }

  let ok = true;
  const removeAll = (storage: Storage | StorageLike | null, keys: Iterable<string>) => {
    if (!storage) return;
    for (const key of keys) {
      try {
        storage.removeItem(key);
      } catch {
        ok = false;
      }
    }
  };
  removeAll(local, localKeys);
  removeAll(session, sessionKeys);

  return { ok, cleared: categories };
}

export interface ClearAppDataWithAudioResult {
  ok: boolean;
  cleared: DataCategory[];
  storageOk: boolean;
  audioCacheCleared: boolean | null;
}

/**
 * Runs storage removal and, when the speech category is included, the supplied
 * audio-cache remover (covering both memory and IndexedDB). Callers must await
 * this — and notifyAppDataCleared — before reporting completion.
 */
export async function clearAppDataWithAudio(
  selection: readonly DataCategory[] | 'all',
  clearAudioCache: () => Promise<boolean>,
  target?: Partial<StorageTarget>
): Promise<ClearAppDataWithAudioResult> {
  const storageResult = clearAppData(selection, target);
  const speechSelected = selection === 'all' || selection.includes('speech');
  let audioCacheCleared: boolean | null = null;
  if (speechSelected) {
    try {
      audioCacheCleared = await clearAudioCache();
    } catch {
      audioCacheCleared = false;
    }
  }
  const storageOk = storageResult.ok;
  return {
    ok: storageOk && audioCacheCleared !== false,
    cleared: storageResult.cleared,
    storageOk,
    audioCacheCleared,
  };
}

/**
 * Broadcasts store/provider notifications so open views refresh immediately
 * (bookmark badges, bookmarks page, Continue reading card, theme, speech).
 */
export function notifyAppDataCleared(categories: readonly DataCategory[]): void {
  if (typeof window === 'undefined') return;
  if (categories.includes('bookmarks')) {
    window.dispatchEvent(new CustomEvent(BOOKMARKS_CHANGED_EVENT));
  }
  if (categories.includes('personalNotes')) {
    window.dispatchEvent(new CustomEvent(PERSONAL_NOTES_CHANGED_EVENT));
  }
  if (categories.includes('lastReading')) {
    window.dispatchEvent(new CustomEvent(LAST_READING_CHANGED_EVENT));
  }
  window.dispatchEvent(
    new CustomEvent<readonly DataCategory[]>(APP_DATA_CLEARED_EVENT, { detail: categories })
  );
}

/**
 * Broadcasts after an import overwrote or merged data so views, theme, and
 * speech reload persisted state without clearing caches or secrets.
 */
export function notifyAppDataUpdated(categories: readonly DataCategory[]): void {
  if (typeof window === 'undefined') return;
  if (categories.includes('bookmarks')) {
    window.dispatchEvent(new CustomEvent(BOOKMARKS_CHANGED_EVENT));
  }
  if (categories.includes('personalNotes')) {
    window.dispatchEvent(new CustomEvent(PERSONAL_NOTES_CHANGED_EVENT));
  }
  if (categories.includes('lastReading')) {
    window.dispatchEvent(new CustomEvent(LAST_READING_CHANGED_EVENT));
  }
  window.dispatchEvent(
    new CustomEvent<readonly DataCategory[]>(APP_DATA_UPDATED_EVENT, { detail: categories })
  );
}

import { describe, expect, it } from 'vitest';
import { clearAppData, getAppDataSummary } from '../src/lib/appData.ts';
import type { StorageLike } from '../src/lib/bookmarks.ts';
import {
  TTS_AUTO_NEXT_KEY,
  TTS_ENGINE_KEY,
  TTS_MOSS_KEY,
  TTS_MOSS_MODEL_KEY,
  TTS_MOSS_VOICE_KEY,
  TTS_RATE_KEY,
  TTS_VOICE_KEY,
} from '../src/lib/tts/settings.ts';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  const api: Storage & { snapshot: () => Record<string, string> } = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    snapshot: () => Object.fromEntries(store.entries()),
  };
  return api;
}

function seedStorage() {
  const local = createMemoryStorage({
    'bot-bookmarks': JSON.stringify([
      {
        kind: 'page',
        slug: 'intro',
        title: 'Introduction',
        href: '/pages/intro',
        savedAt: '2026-01-01T00:00:00.000Z',
      },
    ]),
    'bot-personal-notes': JSON.stringify([
      {
        kind: 'page',
        slug: 'intro',
        title: 'Introduction',
        href: '/pages/intro',
        text: 'My chapter reflection',
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    ]),
    'bot-last-reading': JSON.stringify({
      kind: 'page',
      slug: 'intro',
      title: 'Introduction',
      href: '/pages/intro',
      savedAt: '2026-01-01T00:00:00.000Z',
    }),
    [TTS_ENGINE_KEY]: 'moss',
    [TTS_RATE_KEY]: '1.5',
    'bot-theme': 'dark',
    'bot-unknown-future': 'x',
    'unrelated-site-key': 'keep-me',
  });
  const session = createMemoryStorage({ [TTS_MOSS_KEY]: 'session-secret' });
  return { local, session };
}

describe('app data summary and clearing', () => {
  it('summarizes stored data including a session-only MOSS key', () => {
    const { local, session } = seedStorage();
    const summary = getAppDataSummary({ local, session });
    expect(summary).toEqual({
      bookmarks: 1,
      personalNotes: 1,
      hasLastReading: true,
      hasSpeechSettings: true,
      hasTheme: true,
    });

    expect(
      getAppDataSummary({ local: createMemoryStorage(), session: createMemoryStorage() })
    ).toEqual({
      bookmarks: 0,
      personalNotes: 0,
      hasLastReading: false,
      hasSpeechSettings: false,
      hasTheme: false,
    });
  });

  it('clears only selected categories without touching other app data', () => {
    const { local, session } = seedStorage();
    const result = clearAppData(['lastReading', 'theme'], { local, session });
    expect(result.ok).toBe(true);
    expect(result.cleared).toEqual(['lastReading', 'theme']);
    expect(local.getItem('bot-last-reading')).toBeNull();
    expect(local.getItem('bot-theme')).toBeNull();
    expect(local.getItem('bot-bookmarks')).not.toBeNull();
    expect(local.getItem('bot-personal-notes')).not.toBeNull();

    const noteClear = clearAppData(['personalNotes'], { local, session });
    expect(noteClear.ok).toBe(true);
    expect(local.getItem('bot-personal-notes')).toBeNull();
    expect(local.getItem(TTS_ENGINE_KEY)).toBe('moss');
    expect(session.getItem(TTS_MOSS_KEY)).toBe('session-secret');
  });

  it('clears speech settings from both local and session storage when speech is selected', () => {
    const { local, session } = seedStorage();
    local.setItem(TTS_MOSS_KEY, 'remembered-key');
    local.setItem(TTS_VOICE_KEY, 'voice-uri');
    local.setItem(TTS_AUTO_NEXT_KEY, 'on');
    local.setItem(TTS_MOSS_VOICE_KEY, 'moss-voice');
    local.setItem(TTS_MOSS_MODEL_KEY, 'pro');

    clearAppData(['speech'], { local, session });
    const snap = local.snapshot();
    for (const key of [
      TTS_ENGINE_KEY,
      TTS_VOICE_KEY,
      TTS_RATE_KEY,
      TTS_AUTO_NEXT_KEY,
      TTS_MOSS_VOICE_KEY,
      TTS_MOSS_MODEL_KEY,
      TTS_MOSS_KEY,
    ]) {
      expect(key in snap).toBe(false);
    }
    expect(session.getItem(TTS_MOSS_KEY)).toBeNull();
    expect(local.getItem('bot-theme')).toBe('dark');
    expect(getAppDataSummary({ local, session }).hasSpeechSettings).toBe(false);
  });

  it('clearAppData("all") sweeps every bot- key but leaves unrelated storage alone', () => {
    const { local, session } = seedStorage();
    session.setItem('bot-tts-future', 'y');
    session.setItem('unrelated-service', 'keep-me');

    const result = clearAppData('all', { local, session });
    expect(result.ok).toBe(true);
    expect(result.cleared).toHaveLength(5);

    const snap = local.snapshot();
    expect('bot-bookmarks' in snap).toBe(false);
    expect('bot-personal-notes' in snap).toBe(false);
    expect('bot-unknown-future' in snap).toBe(false);
    expect(local.getItem('unrelated-site-key')).toBe('keep-me');
    expect(local.getItem(TTS_MOSS_KEY)).toBeNull();
    expect(session.getItem(TTS_MOSS_KEY)).toBeNull();
    expect(session.getItem('bot-tts-future')).toBeNull();
    expect(session.getItem('unrelated-service')).toBe('keep-me');
  });

  it('reports ok: false when storage throws during removal', () => {
    const failing: StorageLike = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const result = clearAppData(['theme'], { local: failing, session: null });
    expect(result.ok).toBe(false);
  });
});

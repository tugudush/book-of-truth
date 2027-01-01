import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../src/lib/bookmarks.ts';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  applyBackupImport,
  backupFileName,
  createBackup,
  parseBackup,
  parseBackupText,
  serializeBackup,
  type BackupData,
} from '../src/lib/backup.ts';
import { TTS_MOSS_KEY } from '../src/lib/tts/settings.ts';
import { parseBookmarkEntry, type BookmarkEntry } from '../src/lib/bookmarks.ts';
import { parsePersonalNote, type PersonalNote } from '../src/lib/personalNotes.ts';

function createCompleteBackupData(overrides?: Partial<BackupData>): BackupData {
  const src = seedSource();
  const created = createBackup(src);
  if (!created.ok) throw new Error(created.error);
  return { ...created.backup.data, ...overrides };
}
import type { LastReadingEntry } from '../src/lib/lastReading.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const api: StorageLike & { snapshot: () => Record<string, string> } = {
    getItem: (key) => (store.has(key) ? store.get(key)! : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
    snapshot: () => Object.fromEntries(store.entries()),
  };
  return { api, store };
}

const BOOKMARK_A: BookmarkEntry = parseBookmarkEntry({
  kind: 'page',
  slug: 'intro',
  title: 'Introduction',
  href: '/pages/intro',
  section: 'Introduction',
  note: 'Keep this bookmark note',
  savedAt: '2026-01-01T00:00:00.000Z',
})!;

const NOTE_A: PersonalNote = parsePersonalNote({
  kind: 'page',
  slug: 'intro',
  title: 'Introduction',
  href: '/pages/intro',
  text: 'Personal reflection',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
})!;

const LAST_READING: LastReadingEntry = {
  kind: 'page',
  slug: 'm1',
  title: 'First Message',
  href: '/pages/m1',
  savedAt: '2026-02-01T00:00:00.000Z',
};

function expectBackupError(result: ReturnType<typeof parseBackupText>): string {
  if (result.ok) throw new Error('Expected backup parse to fail, but it succeeded.');
  return result.error;
}

function seedSource(): StorageLike {
  return memoryStorage({
    'bot-bookmarks': JSON.stringify([BOOKMARK_A]),
    'bot-personal-notes': JSON.stringify([NOTE_A]),
    'bot-last-reading': JSON.stringify(LAST_READING),
    'bot-tts-engine': 'moss',
    'bot-tts-voice': 'voice-1',
    'bot-tts-rate': '1.4',
    'bot-tts-auto-next': 'on',
    'bot-tts-moss-voice': 'moss-voice-9',
    'bot-tts-moss-model': 'flash',
    [TTS_MOSS_KEY]: 'super-secret-moss-api-key',
    'bot-theme': 'dark',
  }).api;
}

describe('Book of Truth backup format and validation', () => {
  it('round-trips createBackup -> serializeBackup -> parseBackupText and never exports the MOSS key', () => {
    const source = seedSource();
    const created = createBackup(source, new Date('2027-01-01T12:00:00.000Z'));
    if (!created.ok) throw new Error(created.error);
    const backup = created.backup;
    const text = serializeBackup(backup);

    expect(text).not.toContain('super-secret-moss-api-key');
    expect(text).not.toContain(TTS_MOSS_KEY);
    expect(backupFileName(new Date('2027-01-05T00:00:00.000Z'))).toBe(
      'book-of-truth-backup-2027-01-05.json'
    );

    const parsed = parseBackupText(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.format).toBe(BACKUP_FORMAT);
    expect(parsed.backup.version).toBe(BACKUP_SCHEMA_VERSION);
    expect(parsed.backup.data.bookmarks).toEqual([BOOKMARK_A]);
    expect(parsed.backup.data.personalNotes).toHaveLength(1);
    expect(parsed.backup.data.lastReading?.slug).toBe('m1');
    expect(parsed.backup.data.speech).toEqual({
      engine: 'moss',
      voiceUri: 'voice-1',
      rate: 1.4,
      autoNext: true,
      mossVoice: 'moss-voice-9',
      mossModel: 'flash',
    });
    expect(parsed.backup.data.theme).toBe('dark');
    expect(parsed.warnings).toEqual([]);
  });

  it('rejects empty, foreign, malformed JSON, missing data, or unsupported version files without changing data', () => {
    expect(parseBackupText('   ').ok).toBe(false);
    expect(parseBackupText('{broken').ok).toBe(false);
    expect(parseBackupText('123').ok).toBe(false);
    expect(
      expectBackupError(parseBackupText('{"format":"other-app","version":1,"data":{}}'))
    ).toMatch(/not a Book of Truth backup/);
    expect(parseBackupText(`{"format":"${BACKUP_FORMAT}","data":{}}`).ok).toBe(false);
    expect(parseBackupText(`{"format":"${BACKUP_FORMAT}","version":0,"data":{}}`).ok).toBe(false);
    expect(
      expectBackupError(parseBackupText(`{"format":"${BACKUP_FORMAT}","version":2,"data":{}}`))
    ).toMatch(/newer than the version this app supports/);
    expect(expectBackupError(parseBackupText(`{"format":"${BACKUP_FORMAT}","version":1}`))).toMatch(
      /data section/
    );
    expect(
      parseBackup(
        JSON.parse(
          `{"format":"${BACKUP_FORMAT}","version":1,"data":{"bookmarks":"not-a-list","personalNotes":[],"lastReading":null,"speech":null,"theme":null}}`
        )
      ).ok
    ).toBe(false);
  });

  it('rejects backups missing schema fields even in replace mode, leaving existing data intact', () => {
    const dest = memoryStorage({
      'bot-bookmarks': JSON.stringify([BOOKMARK_A]),
    });
    for (const file of [
      { format: BACKUP_FORMAT, version: 1, data: {} },
      {
        format: BACKUP_FORMAT,
        version: 1,
        data: { bookmarks: [BOOKMARK_A], personalNotes: [], lastReading: null },
      },
      {
        format: BACKUP_FORMAT,
        version: 1,
        data: {
          bookmarks: [BOOKMARK_A],
          personalNotes: [],
          lastReading: null,
          speech: {},
        },
      },
    ]) {
      const parsed = parseBackup(file);
      expect(
        parsed.ok ? '' : parsed.error,
        `backup missing fields should fail: ${JSON.stringify(file.data ?? {})}`
      ).toMatch(/incomplete \(missing /);
    }

    const explicitEmpty = parseBackup({
      format: BACKUP_FORMAT,
      version: 1,
      data: {
        bookmarks: [],
        personalNotes: [],
        lastReading: null,
        speech: {},
        theme: null,
      },
    });
    expect(explicitEmpty.ok === true && explicitEmpty.backup.data.bookmarks.length === 0).toBe(
      true
    );
    const emptyData = explicitEmpty.ok ? explicitEmpty.backup.data : createCompleteBackupData();
    applyBackupImport(emptyData, ['bookmarks'], 'replace', dest.api);
    expect(dest.store.has('bot-bookmarks')).toBe(false);
  });

  it('fails export rather than writing an incomplete file when browser storage cannot be read or holds corrupt data', () => {
    expect(createBackup(null).ok).toBe(false);

    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem() {},
      removeItem() {},
    };
    expect(createBackup(throwing).ok).toBe(false);

    for (const badValue of ['{not json', '"not-a-list"', '{"kind":"page"}']) {
      const corruptList = memoryStorage({ 'bot-bookmarks': badValue }).api;
      const result = createBackup(corruptList);
      expect(result.ok ? '' : result.error).toContain('bookmarks');

      const result2 = applyBackupImport(
        createCompleteBackupData(),
        ['bookmarks', 'personalNotes'],
        'merge',
        corruptList
      );
      expect(result2.failures).toContainEqual({
        category: 'bookmarks',
        operation: 'write',
      });
      expect(corruptList.getItem('bot-bookmarks')).toBe(badValue);
    }

    const corruptPersonalNotes = memoryStorage({ 'bot-personal-notes': '[broken' }).api;
    expect(createBackup(corruptPersonalNotes).ok).toBe(false);

    const corruptLastReading = memoryStorage({
      'bot-last-reading': '{"kind":99}',
    }).api;
    expect(createBackup(corruptLastReading).ok).toBe(false);
  });

  it('skips invalid and duplicate entries with warnings rather than failing the whole file', () => {
    const result = parseBackup({
      format: BACKUP_FORMAT,
      version: 1,
      data: {
        bookmarks: [
          BOOKMARK_A,
          { ...BOOKMARK_A, title: 'Duplicate in file' },
          { ...BOOKMARK_A, slug: 'bad', href: 'javascript:alert(1)' },
          { ...BOOKMARK_A, slug: 'bad-note', note: 123 },
        ],
        personalNotes: [
          NOTE_A,
          { ...NOTE_A, text: '   ' },
          { ...NOTE_A, id: 'spoofed', slug: 'other', href: '//evil.test' },
        ],
        lastReading: { kind: 'unknown', slug: 'x' },
        speech: { engine: 'robot', rate: 99, autoNext: 'always', mossKey: 'should-be-ignored' },
        theme: 'neon',
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.data.bookmarks).toHaveLength(1);
    expect(result.backup.data.personalNotes).toHaveLength(1);
    expect(result.backup.data.lastReading).toBeNull();
    expect(result.backup.data.speech).toEqual({
      engine: null,
      voiceUri: null,
      rate: null,
      autoNext: null,
      mossVoice: null,
      mossModel: null,
    });
    expect(result.backup.data.theme).toBeNull();
    expect(result.warnings.length).toBeGreaterThanOrEqual(8);
  });
});

describe('applyBackupImport merge and replace', () => {
  function sampleData(overrides?: Partial<BackupData>): BackupData {
    return createCompleteBackupData(overrides);
  }

  it('merge adds missing bookmarks without overwriting bookmark notes, and picks newer personal notes', () => {
    const dest = memoryStorage({
      'bot-bookmarks': JSON.stringify([
        { ...BOOKMARK_A, note: 'Existing note kept on merge', savedAt: '2026-01-05T00:00:00.000Z' },
      ]),
      'bot-personal-notes': JSON.stringify([NOTE_A]),
      [TTS_MOSS_KEY]: 'dest-secret-key',
      'bot-tts-rate': '1.8',
    });
    const incomingBookmark = {
      ...BOOKMARK_A,
      slug: 'second',
      title: 'Second Message',
      href: '/pages/second',
    };
    const olderNote = { ...NOTE_A, text: 'Old version', updatedAt: '2026-01-02T00:00:00.000Z' };
    const newerNote = {
      ...NOTE_A,
      text: 'Newer note from backup',
      updatedAt: '2026-06-01T00:00:00.000Z',
    };

    const olderResult = applyBackupImport(
      sampleData({
        bookmarks: [BOOKMARK_A, incomingBookmark],
        personalNotes: [olderNote],
        lastReading: LAST_READING,
      }),
      ['bookmarks', 'personalNotes', 'lastReading', 'speech', 'theme'],
      'merge',
      dest.api
    );
    expect(olderResult.addedBookmarks).toBe(1);
    expect(olderResult.failures).toEqual([]);
    const savedBookmarks = JSON.parse(dest.store.get('bot-bookmarks')!) as Array<{
      slug: string;
      note?: string;
    }>;
    const intro = savedBookmarks.find((b) => b.slug === 'intro');
    expect(intro?.note).toBe('Existing note kept on merge');
    expect(savedBookmarks.some((b) => b.slug === 'second')).toBe(true);

    const notesNow = JSON.parse(dest.store.get('bot-personal-notes')!) as Array<{ text: string }>;
    expect(notesNow[0].text).toBe(NOTE_A.text); // older incoming did not overwrite newer local

    const mergeNewer = applyBackupImport(
      sampleData({ personalNotes: [newerNote] }),
      ['personalNotes'],
      'merge',
      dest.api
    );
    expect(mergeNewer.failures).toEqual([]);
    expect(JSON.parse(dest.store.get('bot-personal-notes')!)[0].text).toBe(
      'Newer note from backup'
    );

    // Merge kept existing rate 1.8 and filled unset preferences; never touched API key.
    expect(dest.store.get('bot-tts-rate')).toBe('1.8');
    expect(dest.store.get('bot-tts-engine')).toBe('moss');
    expect(dest.store.get(TTS_MOSS_KEY)).toBe('dest-secret-key');
    expect(dest.store.get('bot-theme')).toBe('dark');
    expect(JSON.parse(dest.store.get('bot-last-reading')!).slug).toBe(LAST_READING.slug);
  });

  it('replace overwrites selected categories, clears empty ones, and preserves MOSS API key', () => {
    const dest = memoryStorage({
      'bot-bookmarks': JSON.stringify([{ ...BOOKMARK_A, slug: 'old-bm', href: '/pages/old-bm' }]),
      'bot-personal-notes': JSON.stringify([NOTE_A]),
      [TTS_MOSS_KEY]: 'dest-secret-key',
      'bot-tts-voice': 'dest-voice',
      'bot-theme': 'light',
    });
    const incoming = sampleData({
      bookmarks: [],
      personalNotes: [],
      lastReading: null,
      speech: {
        engine: null,
        voiceUri: null,
        rate: 1.25,
        autoNext: false,
        mossVoice: null,
        mossModel: null,
      },
      theme: 'dark',
    });
    const result = applyBackupImport(
      incoming,
      ['bookmarks', 'personalNotes', 'lastReading', 'speech', 'theme'],
      'replace',
      dest.api
    );
    expect(result.failures).toEqual([]);
    expect(dest.store.has('bot-bookmarks')).toBe(false);
    expect(dest.store.has('bot-personal-notes')).toBe(false);
    expect(dest.store.has('bot-last-reading')).toBe(false);
    expect(dest.store.get('bot-tts-rate')).toBe('1.25');
    expect(dest.store.get('bot-tts-auto-next')).toBe('off');
    expect(dest.store.has('bot-tts-voice')).toBe(false);
    expect(dest.store.get('bot-theme')).toBe('dark');
    expect(dest.store.get(TTS_MOSS_KEY)).toBe('dest-secret-key');
  });

  it('applies only selected categories and reports storage failures', () => {
    const dest = memoryStorage();
    applyBackupImport(sampleData(), ['theme'], 'merge', dest.api);
    expect(dest.store.get('bot-theme')).toBe('dark');
    expect(dest.store.has('bot-bookmarks')).toBe(false);

    const throwing: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const failed = applyBackupImport(sampleData(), ['bookmarks', 'theme'], 'replace', throwing);
    expect(failed.failures.map((f) => f.category)).toEqual(['bookmarks', 'theme']);
  });
});

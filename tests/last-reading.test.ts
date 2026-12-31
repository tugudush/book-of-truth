import { describe, expect, it } from 'vitest';
import {
  LAST_READING_STORAGE_KEY,
  clearLastReading,
  loadLastReading,
  parseLastReading,
  resolveLastReadingHref,
  saveLastReading,
  type LastReadingEntry,
} from '../src/lib/lastReading.ts';
import { sameReadingPosition } from '../src/lib/lastReading.ts';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

const sample: LastReadingEntry = {
  kind: 'page',
  slug: 'intro',
  title: 'Book of Truth: Introduction',
  href: '/pages/intro',
  section: 'Introduction',
  savedAt: '2026-12-31T00:00:00.000Z',
};

describe('last reading position', () => {
  it('parses valid entries and rejects malformed or unsafe data', () => {
    expect(parseLastReading(null)).toBeNull();
    expect(parseLastReading('{bad json')).toBeNull();
    expect(parseLastReading('[]')).toBeNull();
    expect(parseLastReading('null')).toBeNull();

    expect(parseLastReading(JSON.stringify(sample))).toEqual(sample);

    const withExtras = {
      ...sample,
      number: 0,
      section: undefined,
      date: undefined,
    };
    expect(parseLastReading(JSON.stringify(withExtras))).toBeNull();
    expect(parseLastReading(JSON.stringify({ ...sample, href: '//evil.example' }))).toBeNull();
    expect(parseLastReading(JSON.stringify({ ...sample, href: 'javascript:alert(1)' }))).toBeNull();
    expect(parseLastReading(JSON.stringify({ ...sample, kind: 'chapter' }))).toBeNull();
    expect(parseLastReading(JSON.stringify({ ...sample, slug: '   ' }))).toBeNull();
    expect(parseLastReading(JSON.stringify({ ...sample, savedAt: 'not-a-date' }))).toBeNull();

    const validPage = parseLastReading(
      JSON.stringify({ ...sample, number: 42, section: undefined })
    );
    expect(validPage?.number).toBe(42);
    expect(validPage).not.toHaveProperty('section');
  });

  it('loads, saves, and clears through storage, tolerating storage failures', () => {
    const storage = createMemoryStorage();
    expect(loadLastReading(storage)).toBeNull();
    expect(saveLastReading(storage, sample)).toBe(true);
    expect(storage.getItem(LAST_READING_STORAGE_KEY)).not.toBeNull();
    expect(loadLastReading(storage)).toEqual(sample);
    expect(clearLastReading(storage)).toBe(true);
    expect(loadLastReading(storage)).toBeNull();

    const throwing = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('quota');
      },
      removeItem() {
        throw new Error('blocked');
      },
    };
    expect(loadLastReading(throwing)).toBeNull();
    expect(saveLastReading(throwing, sample)).toBe(false);
    expect(clearLastReading(throwing)).toBe(false);
    expect(loadLastReading(null)).toBeNull();
  });

  it('resolves hrefs and compares positions ignoring savedAt', () => {
    expect(resolveLastReadingHref({ kind: 'page', slug: 'a' })).toBe('/pages/a');
    expect(resolveLastReadingHref({ kind: 'resource', slug: 'b' }, '/bot/')).toBe(
      '/bot/resources/b'
    );
    const input: Omit<LastReadingEntry, 'savedAt'> = {
      kind: sample.kind,
      slug: sample.slug,
      title: sample.title,
      href: sample.href,
      section: sample.section,
    };
    expect(sameReadingPosition(sample, input)).toBe(true);
    expect(sameReadingPosition(sample, { ...input, slug: 'other' })).toBe(false);
    expect(sameReadingPosition(null, input)).toBe(false);
  });
});

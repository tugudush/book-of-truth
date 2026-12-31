import {
  MOSS_CACHE_DB_NAME,
  MOSS_CACHE_MAX_BYTES,
  MOSS_CACHE_MAX_ENTRIES,
  MOSS_CACHE_MEMORY_ENTRIES,
  MOSS_CACHE_STORE,
} from './settings.ts';

export interface AudioCacheKeyInput {
  model: string;
  voiceId: string;
  language: string;
  text: string;
}

export interface MossAudioCache {
  get(key: string): Promise<Blob | null>;
  put(key: string, blob: Blob): Promise<void>;
  clear(): Promise<boolean>;
}

export interface MossAudioCacheOptions {
  memoryEntries?: number;
  maxBytes?: number;
  maxEntries?: number;
  indexedDB?: IndexedDbLike | null;
  dbName?: string;
  storeName?: string;
}

/** The slice of `IDBFactory` the cache uses; lets tests pass a stub. */
export interface IndexedDbLike {
  open(name: string, version?: number): IDBOpenDBRequest;
  deleteDatabase(name: string): IDBOpenDBRequest;
}

interface CacheRecord {
  key: string;
  blob: Blob;
  bytes: number;
  lastUsed: number;
}

function toCacheRecord(value: unknown): CacheRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  if (!('key' in value) || !('blob' in value) || !('bytes' in value) || !('lastUsed' in value)) {
    return null;
  }
  const { key, blob, bytes, lastUsed } = value;
  if (typeof key !== 'string') return null;
  if (!(blob instanceof Blob)) return null;
  if (typeof bytes !== 'number') return null;
  if (typeof lastUsed !== 'number') return null;
  return { key, blob, bytes, lastUsed };
}

function fnv1aHex(text: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & mask;
  }
  return `fnv1a-${hash.toString(16).padStart(16, '0')}`;
}

/**
 * Stable cache key for synthesized audio. Rate is intentionally excluded: it
 * is applied at playback time via `HTMLAudioElement.playbackRate`.
 */
export async function audioCacheKey(input: AudioCacheKeyInput): Promise<string> {
  const payload = `${input.model}\u0000${input.voiceId}\u0000${input.language}\u0000${input.text}`;
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof TextEncoder !== 'undefined') {
    try {
      const digest = await subtle.digest('SHA-256', new TextEncoder().encode(payload));
      return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch {
      // Fall through to the non-crypto hash.
    }
  }
  return fnv1aHex(payload);
}

class MemoryLru {
  private readonly map = new Map<string, Blob>();
  private readonly maxEntries: number;

  constructor(maxEntries: number) {
    this.maxEntries = maxEntries;
  }

  get(key: string): Blob | null {
    const blob = this.map.get(key);
    if (!blob) return null;
    this.map.delete(key);
    this.map.set(key, blob);
    return blob;
  }

  set(key: string, blob: Blob): void {
    this.map.delete(key);
    this.map.set(key, blob);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }
}

interface IndexedDbStore {
  get(key: string): Promise<Blob | null>;
  put(key: string, blob: Blob): Promise<void>;
  clear(): Promise<boolean>;
}

/** IndexedDB is an optimization; a stuck operation must not stall playback. */
const IDB_OPEN_TIMEOUT_MS = 1_500;
const IDB_REQUEST_TIMEOUT_MS = 2_000;
const IDB_TRANSACTION_TIMEOUT_MS = 5_000;

function openDatabase(
  factory: IndexedDbLike,
  dbName: string,
  storeName: string
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      action();
    };
    const timer = setTimeout(() => {
      finish(() => reject(new Error('IndexedDB open timed out')));
    }, IDB_OPEN_TIMEOUT_MS);
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(dbName, 1);
    } catch (error) {
      finish(() => reject(error));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) {
        const store = db.createObjectStore(storeName, { keyPath: 'key' });
        store.createIndex('lastUsed', 'lastUsed');
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      if (settled) {
        // A late success after a timeout must not leak an open connection.
        database.close();
        return;
      }
      finish(() => resolve(database));
    };
    request.onerror = () => finish(() => reject(request.error));
    request.onblocked = () => finish(() => reject(new Error('IndexedDB blocked')));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('IndexedDB request timed out'));
    }, IDB_REQUEST_TIMEOUT_MS);
    request.onsuccess = () => {
      clearTimeout(timer);
      resolve(request.result);
    };
    request.onerror = () => {
      clearTimeout(timer);
      reject(request.error);
    };
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('IndexedDB transaction timed out'));
    }, IDB_TRANSACTION_TIMEOUT_MS);
    const finish = (action: () => void) => {
      clearTimeout(timer);
      action();
    };
    transaction.oncomplete = () => finish(() => resolve());
    transaction.onerror = () => finish(() => reject(transaction.error));
    transaction.onabort = () => finish(() => reject(transaction.error));
  });
}

function createIndexedDbStore(
  factory: IndexedDbLike,
  dbName: string,
  storeName: string,
  maxBytes: number,
  maxEntries: number
): IndexedDbStore {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const db = (): Promise<IDBDatabase> => {
    if (!dbPromise) {
      const attempt = openDatabase(factory, dbName, storeName);
      dbPromise = attempt;
      attempt.catch(() => {
        if (dbPromise === attempt) dbPromise = null;
      });
      return attempt;
    }
    return dbPromise;
  };

  const reset = (database: IDBDatabase | null): void => {
    dbPromise = null;
    if (!database) return;
    try {
      database.close();
    } catch {
      // Already closed or unusable.
    }
  };

  async function evict(database: IDBDatabase): Promise<void> {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const index = store.index('lastUsed');
    const entries: Array<{ key: string; bytes: number }> = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('IndexedDB cursor timed out'));
      }, IDB_TRANSACTION_TIMEOUT_MS);
      const cursorRequest = index.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) {
          clearTimeout(timer);
          resolve();
          return;
        }
        const record = toCacheRecord(cursor.value);
        if (record) entries.push({ key: record.key, bytes: record.bytes });
        cursor.continue();
      };
      cursorRequest.onerror = () => {
        clearTimeout(timer);
        reject(cursorRequest.error);
      };
    });
    let totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
    let count = entries.length;
    for (const entry of entries) {
      if (totalBytes <= maxBytes && count <= maxEntries) break;
      store.delete(entry.key);
      totalBytes -= entry.bytes;
      count -= 1;
    }
    await transactionDone(transaction);
  }

  return {
    async get(key: string): Promise<Blob | null> {
      let database: IDBDatabase | null = null;
      try {
        database = await db();
        const transaction = database.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const record = toCacheRecord(await requestResult(store.get(key)));
        if (!record) return null;
        store.put({ ...record, lastUsed: Date.now() });
        await transactionDone(transaction);
        return record.blob;
      } catch (error) {
        reset(database);
        throw error;
      }
    },
    async put(key: string, blob: Blob): Promise<void> {
      let database: IDBDatabase | null = null;
      try {
        database = await db();
        const transaction = database.transaction(storeName, 'readwrite');
        transaction.objectStore(storeName).put({
          key,
          blob,
          bytes: blob.size,
          lastUsed: Date.now(),
        } satisfies CacheRecord);
        await transactionDone(transaction);
        await evict(database);
      } catch (error) {
        reset(database);
        throw error;
      }
    },
    async clear(): Promise<boolean> {
      const pending = dbPromise;
      dbPromise = null;
      if (pending) {
        const database = await pending.catch(() => null);
        if (database) database.close();
      }
      // Always delete the database: audio cached in a previous page load
      // exists even when this load never opened it.
      return await new Promise<boolean>((resolve) => {
        let request: IDBOpenDBRequest;
        try {
          request = factory.deleteDatabase(dbName);
        } catch {
          resolve(false);
          return;
        }
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(ok);
        };
        const timer = setTimeout(() => finish(false), IDB_TRANSACTION_TIMEOUT_MS);
        request.onsuccess = () => finish(true);
        request.onerror = () => finish(false);
        request.onblocked = () => finish(false);
      });
    },
  };
}

function createMemoryStore(maxBytes: number, maxEntries: number): IndexedDbStore {
  const records = new Map<string, CacheRecord>();
  return {
    async get(key: string): Promise<Blob | null> {
      const record = records.get(key);
      if (!record) return null;
      record.lastUsed = Date.now();
      return record.blob;
    },
    async put(key: string, blob: Blob): Promise<void> {
      records.set(key, {
        key,
        blob,
        bytes: blob.size,
        lastUsed: Date.now(),
      });
      const ordered = [...records.values()].sort((a, b) => a.lastUsed - b.lastUsed);
      let totalBytes = ordered.reduce((sum, record) => sum + record.bytes, 0);
      let count = ordered.length;
      for (const record of ordered) {
        if (totalBytes <= maxBytes && count <= maxEntries) break;
        records.delete(record.key);
        totalBytes -= record.bytes;
        count -= 1;
      }
    },
    async clear(): Promise<boolean> {
      records.clear();
      return true;
    },
  };
}

/**
 * Two-layer audio cache: a small in-memory LRU in front of an IndexedDB LRU.
 * Any persistent-storage failure degrades silently to memory-only.
 */
export function createMossAudioCache(options: MossAudioCacheOptions = {}): MossAudioCache {
  const memory = new MemoryLru(options.memoryEntries ?? MOSS_CACHE_MEMORY_ENTRIES);
  const maxBytes = options.maxBytes ?? MOSS_CACHE_MAX_BYTES;
  const maxEntries = options.maxEntries ?? MOSS_CACHE_MAX_ENTRIES;
  const factory =
    options.indexedDB === undefined
      ? typeof globalThis.indexedDB === 'undefined'
        ? null
        : globalThis.indexedDB
      : options.indexedDB;
  const store: IndexedDbStore = factory
    ? createIndexedDbStore(
        factory,
        options.dbName ?? MOSS_CACHE_DB_NAME,
        options.storeName ?? MOSS_CACHE_STORE,
        maxBytes,
        maxEntries
      )
    : createMemoryStore(maxBytes, maxEntries);

  return {
    async get(key: string): Promise<Blob | null> {
      const cached = memory.get(key);
      if (cached) return cached;
      try {
        const blob = await store.get(key);
        if (blob) memory.set(key, blob);
        return blob;
      } catch {
        return null;
      }
    },
    async put(key: string, blob: Blob): Promise<void> {
      memory.set(key, blob);
      try {
        await store.put(key, blob);
      } catch {
        // Quota or private-mode failures leave the memory cache working.
      }
    },
    async clear(): Promise<boolean> {
      memory.clear();
      try {
        return await store.clear();
      } catch {
        return false;
      }
    },
  };
}

import {
  clearLastReading,
  LAST_READING_CHANGED_EVENT,
  LAST_READING_STORAGE_KEY,
  loadLastReading,
  sameReadingPosition,
  saveLastReading,
  type LastReadingEntry,
  type LastReadingInput,
} from './lastReading.ts';

let snapshot: LastReadingEntry | null = null;
let snapshotRaw: string | null = null;
let initialized = false;
let listening = false;
const listeners = new Set<() => void>();

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readRaw(): string | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    return storage.getItem(LAST_READING_STORAGE_KEY);
  } catch {
    return null;
  }
}

function refresh(): void {
  const raw = readRaw();
  if (initialized && raw === snapshotRaw) return;
  initialized = true;
  snapshotRaw = raw;
  snapshot = loadLastReading(getStorage());
  for (const listener of listeners) listener();
}

function startListening(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener(LAST_READING_CHANGED_EVENT, refresh);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('storage', (event) => {
    if (event.key === LAST_READING_STORAGE_KEY || event.key === null) refresh();
  });
}

export function subscribeLastReading(listener: () => void): () => void {
  startListening();
  listeners.add(listener);
  if (listeners.size === 1) refresh();
  return () => {
    listeners.delete(listener);
  };
}

export function getLastReadingSnapshot(): LastReadingEntry | null {
  if (!initialized) {
    const raw = readRaw();
    initialized = true;
    snapshotRaw = raw;
    snapshot = loadLastReading(getStorage());
  }
  return snapshot;
}

export function getLastReadingServerSnapshot(): LastReadingEntry | null {
  return null;
}

function notify(): void {
  refresh();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LAST_READING_CHANGED_EVENT));
  }
}

export function recordLastReading(input: LastReadingInput): boolean {
  const storage = getStorage();
  if (sameReadingPosition(loadLastReading(storage), input)) return true;
  const entry: LastReadingEntry = {
    kind: input.kind,
    slug: input.slug.trim(),
    title: input.title.trim(),
    href: input.href,
    savedAt: new Date().toISOString(),
    ...(input.section ? { section: input.section } : {}),
    ...(input.date ? { date: input.date } : {}),
    ...(input.number !== undefined ? { number: input.number } : {}),
  };
  const ok = saveLastReading(storage, entry);
  if (ok) notify();
  return ok;
}

export function clearLastReadingEntry(): boolean {
  const ok = clearLastReading(getStorage());
  if (ok) notify();
  return ok;
}

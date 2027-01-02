export const MOSS_MODELS = {
  pro: 'moss-tts-2.0-pro-preview',
  flash: 'moss-tts-2.0-flash-preview',
} as const;

export type MossModelKey = keyof typeof MOSS_MODELS;
export type MossModelId = (typeof MOSS_MODELS)[MossModelKey];

export const DEFAULT_MOSS_MODEL: MossModelKey = 'pro';
export const MOSS_MODEL_IDS: readonly MossModelId[] = [MOSS_MODELS.pro, MOSS_MODELS.flash];

/**
 * Optional curated English narration voice. When empty, the reader picks the
 * first voice returned by the public voice list.
 */
export const DEFAULT_MOSS_VOICE_ID = '';

/** Curated public MOSS voices used by Automatic voice mode per message sender. */
export const MOSS_AUTO_VOICE_IDS = {
  jesus: '8145ed9d-8938-4eaf-9a33-8a0973585334',
  mary: 'ac3d9ccb-469d-4c90-9c70-6375e803955f',
} as const;

export const MOSS_AUTO_VOICE_NAMES = {
  jesus: 'Osric',
  mary: 'Iona',
} as const;

export const MOSS_LANGUAGE = 'English';
export const MOSS_PROXY_BASE = '/api/moss';
export const MOSS_API_KEYS_URL = 'https://platform.moss.cn/en/app/api-keys';
export const MOSS_USAGE_URL = 'https://platform.moss.cn/en/app/usage';

// Packed segments are large, and MOSS serves the account at a roughly fixed
// character rate, so prefetching several at once only makes every request
// slower (and risks the proxy's upstream timeout). Prefetch one at a time,
// starting once the current segment is audible.
export const MOSS_MAX_CONCURRENT = 1;
// Longer than the proxy's 60 s upstream timeout so a slow synthesis returns
// its error instead of being aborted and retried on the client.
export const MOSS_REQUEST_TIMEOUT_MS = 65_000;
export const MOSS_RETRY_DELAY_MS = 600;
// Continuation watchdog for MOSS: must outlast the client's worst case (a
// request plus one retry) so it only fires when synthesis never settles.
export const MOSS_AUTO_START_TIMEOUT_MS =
  MOSS_REQUEST_TIMEOUT_MS * 2 + MOSS_RETRY_DELAY_MS + 10_000;

export const MOSS_CACHE_DB_NAME = 'book-of-truth-tts';
export const MOSS_CACHE_STORE = 'audio';
export const MOSS_CACHE_MAX_BYTES = 200 * 1024 * 1024;
export const MOSS_CACHE_MAX_ENTRIES = 500;
export const MOSS_CACHE_MEMORY_ENTRIES = 40;

export function isMossModelKey(value: unknown): value is MossModelKey {
  return value === 'pro' || value === 'flash';
}

export function isMossModelId(value: unknown): value is MossModelId {
  return value === MOSS_MODELS.pro || value === MOSS_MODELS.flash;
}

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

export const MOSS_LANGUAGE = 'English';
export const MOSS_PROXY_BASE = '/api/moss';
export const MOSS_API_KEYS_URL = 'https://platform.moss.cn/en/app/api-keys';
export const MOSS_USAGE_URL = 'https://platform.moss.cn/en/app/usage';

export const MOSS_MAX_CONCURRENT = 2;
export const MOSS_PREFETCH_COUNT = 2;
export const MOSS_REQUEST_TIMEOUT_MS = 30_000;
export const MOSS_RETRY_DELAY_MS = 600;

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

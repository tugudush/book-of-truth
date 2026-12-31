import type { SpeechErrorCode } from '../types.ts';
import {
  MOSS_LANGUAGE,
  MOSS_PROXY_BASE,
  MOSS_REQUEST_TIMEOUT_MS,
  MOSS_RETRY_DELAY_MS,
  type MossModelId,
} from './settings.ts';

export class MossTtsError extends Error {
  readonly code: SpeechErrorCode;

  constructor(code: SpeechErrorCode) {
    super(code);
    this.name = 'MossTtsError';
    this.code = code;
  }
}

export class MossAbortError extends Error {
  constructor() {
    super('Aborted');
    this.name = 'AbortError';
  }
}

export function isMossAbortError(error: unknown): boolean {
  return (
    error instanceof MossAbortError ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as { name?: unknown }).name === 'AbortError')
  );
}

export interface MossVoiceTag {
  taxonomy: 'scene' | 'style';
  key: string;
  label: string;
}

export interface MossVoice {
  id: string;
  name: string;
  language: string;
  accent?: string;
  gender?: string;
  ageRange?: string;
  tone?: string;
  description?: string;
  tags: string[];
  voiceTags: MossVoiceTag[];
}

export interface MossVoiceQuery {
  language?: string;
  accent?: string;
  gender?: string;
  ageRange?: string;
  sceneTags?: readonly string[];
  styleTags?: readonly string[];
  limit?: number;
  after?: string;
  keyword?: string;
}

export interface MossVoiceList {
  voices: MossVoice[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface MossConfig {
  serverKey: boolean;
}

export interface MossSynthesizeRequest {
  text: string;
  voiceId: string;
  model: MossModelId;
  language?: string;
  signal?: AbortSignal;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Minimal client surface the adapter and controller need; `MossTtsClient` satisfies it. */
export interface MossClientLike {
  setApiKey(key: string | null): void;
  synthesize(request: MossSynthesizeRequest): Promise<Blob>;
  listVoices(query?: MossVoiceQuery, signal?: AbortSignal): Promise<MossVoiceList>;
  fetchConfig(signal?: AbortSignal): Promise<MossConfig>;
}

export interface MossTtsClientOptions {
  fetch?: FetchLike;
  baseUrl?: string;
  timeoutMs?: number;
  retryDelayMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function parseVoiceTag(raw: unknown): MossVoiceTag | null {
  if (!isRecord(raw)) return null;
  const taxonomy = optionalString(raw.taxonomy_key);
  if (taxonomy !== 'scene' && taxonomy !== 'style') return null;
  const key = optionalString(raw.tag_key);
  if (!key) return null;
  return {
    taxonomy,
    key,
    label: optionalString(raw.label_en) ?? optionalString(raw.label) ?? key,
  };
}

function parseVoice(raw: unknown): MossVoice | null {
  if (!isRecord(raw)) return null;
  const id = optionalString(raw.id) ?? optionalString(raw.voice_id);
  if (!id) return null;
  const name = optionalString(raw.name) ?? optionalString(raw.voice_name) ?? id;
  const language = optionalString(raw.language) ?? '';
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((tag): tag is string => typeof tag === 'string')
    : [];
  const voiceTags = Array.isArray(raw.voice_tags)
    ? raw.voice_tags.map(parseVoiceTag).filter((tag): tag is MossVoiceTag => tag !== null)
    : [];
  return {
    id,
    name,
    language,
    ...(optionalString(raw.accent) ? { accent: optionalString(raw.accent) } : {}),
    ...(optionalString(raw.gender) ? { gender: optionalString(raw.gender) } : {}),
    ...(optionalString(raw.age_range) ? { ageRange: optionalString(raw.age_range) } : {}),
    ...(optionalString(raw.tone) ? { tone: optionalString(raw.tone) } : {}),
    ...(optionalString(raw.description) ? { description: optionalString(raw.description) } : {}),
    tags,
    voiceTags,
  };
}

export function parseVoiceList(raw: unknown): MossVoiceList {
  if (!isRecord(raw) || !Array.isArray(raw.data)) {
    throw new MossTtsError('moss-invalid-response');
  }
  const voices: MossVoice[] = [];
  const seen = new Set<string>();
  for (const item of raw.data) {
    const voice = parseVoice(item);
    if (!voice || seen.has(voice.id)) continue;
    seen.add(voice.id);
    voices.push(voice);
  }
  return {
    voices,
    hasMore: raw.has_more === true,
    nextCursor:
      typeof raw.next_cursor === 'string' && raw.next_cursor.length > 0 ? raw.next_cursor : null,
  };
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new MossAbortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new MossAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class MossTtsClient implements MossClientLike {
  private readonly fetchImpl: FetchLike;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private apiKey: string | null;

  constructor(options: MossTtsClientOptions = {}) {
    this.fetchImpl =
      options.fetch ??
      ((input, init) =>
        init === undefined ? globalThis.fetch(input) : globalThis.fetch(input, init));
    this.baseUrl = (options.baseUrl ?? MOSS_PROXY_BASE).replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? MOSS_REQUEST_TIMEOUT_MS;
    this.retryDelayMs = options.retryDelayMs ?? MOSS_RETRY_DELAY_MS;
    this.sleep = options.sleep ?? defaultSleep;
    this.apiKey = null;
  }

  setApiKey(key: string | null): void {
    this.apiKey = key && key.trim().length > 0 ? key.trim() : null;
  }

  async synthesize(request: MossSynthesizeRequest): Promise<Blob> {
    return this.withRetry(request.signal, async () => {
      const response = await this.request('/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: request.model,
          input: request.text,
          voice_id: request.voiceId,
          language: request.language ?? MOSS_LANGUAGE,
          response_format: 'mp3',
          delivery_method: 'audio',
        }),
        signal: request.signal,
      });
      if (!response.ok) throw await this.mapHttpError(response);
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) {
        throw new MossTtsError('moss-unavailable');
      }
      if (!contentType.startsWith('audio/')) {
        throw new MossTtsError('moss-invalid-response');
      }
      const blob = await response.blob();
      if (blob.size === 0) throw new MossTtsError('moss-invalid-response');
      return blob;
    });
  }

  async listVoices(query: MossVoiceQuery = {}, signal?: AbortSignal): Promise<MossVoiceList> {
    const params = new URLSearchParams();
    if (query.language) params.append('language', query.language);
    if (query.accent) params.append('accent', query.accent);
    if (query.gender) params.append('gender', query.gender);
    if (query.ageRange) params.append('age_range', query.ageRange);
    for (const tag of query.sceneTags ?? []) params.append('scene_tags', tag);
    for (const tag of query.styleTags ?? []) params.append('style_tags', tag);
    if (query.limit !== undefined) {
      params.set('limit', String(Math.min(Math.max(query.limit, 1), 100)));
    }
    if (query.after) params.set('after', query.after);
    if (query.keyword) params.set('keyword', query.keyword);
    const queryString = params.toString();
    const response = await this.request(`/voices${queryString ? `?${queryString}` : ''}`, {
      method: 'GET',
      signal,
    });
    if (!response.ok) throw await this.mapHttpError(response);
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('json')) {
      throw new MossTtsError('moss-unavailable');
    }
    return parseVoiceList(await response.json());
  }

  async fetchConfig(signal?: AbortSignal): Promise<MossConfig> {
    const response = await this.request('/config', { method: 'GET', signal, auth: false });
    if (!response.ok) throw new MossTtsError('moss-unavailable');
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('json')) {
      throw new MossTtsError('moss-unavailable');
    }
    const data: unknown = await response.json();
    return {
      serverKey: isRecord(data) && data.serverKey === true,
    };
  }

  private async request(
    path: string,
    init: RequestInit & { signal?: AbortSignal; auth?: boolean }
  ): Promise<Response> {
    const controller = new AbortController();
    const external = init.signal;
    let timedOut = false;
    const onAbort = () => controller.abort();
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    try {
      const headers = new Headers(init.headers);
      if (init.auth !== false && this.apiKey) {
        headers.set('Authorization', `Bearer ${this.apiKey}`);
      }
      return await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) throw new MossTtsError('network');
      if (isMossAbortError(error) || external?.aborted) {
        throw new MossAbortError();
      }
      throw new MossTtsError('network');
    } finally {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    }
  }

  private async withRetry<T>(signal: AbortSignal | undefined, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      const retryable = error instanceof MossTtsError && error.code === 'network';
      if (!retryable || signal?.aborted) throw error;
      await this.sleep(this.retryDelayMs, signal);
      if (signal?.aborted) throw new MossAbortError();
      return run();
    }
  }

  private async mapHttpError(response: Response): Promise<MossTtsError> {
    const status = response.status;
    let code: string | null = null;
    let type: string | null = null;
    try {
      const data: unknown = await response.json();
      if (isRecord(data) && isRecord(data.error)) {
        code = typeof data.error.code === 'string' ? data.error.code : null;
        type = typeof data.error.type === 'string' ? data.error.type : null;
      }
    } catch {
      // Non-JSON error body; map by status alone.
    }
    if (status === 401 || status === 403) {
      return new MossTtsError('moss-unauthorized');
    }
    if (status === 402 || code === 'insufficient_credits' || type === 'billing_error') {
      return new MossTtsError('moss-credits');
    }
    if (status === 404) {
      // Only an explicit voice error means the voice is gone; a generic
      // `not_found_error` (wrong path, missing deployment) is not a voice
      // problem.
      return code === 'voice_not_found'
        ? new MossTtsError('moss-voice-not-found')
        : new MossTtsError('moss-unavailable');
    }
    if (
      status === 429 ||
      type === 'rate_limit_error' ||
      code === 'rate_limit_exceeded' ||
      code === 'concurrency_limit_exceeded'
    ) {
      return new MossTtsError('moss-rate-limited');
    }
    if (status >= 500) return new MossTtsError('network');
    return new MossTtsError('moss-invalid-response');
  }
}

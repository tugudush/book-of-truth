import type { IncomingMessage, ServerResponse } from 'node:http';

export const MOSS_API_BASE = 'https://api.moss.cn';
export const MOSS_API_KEY_ENV = 'MOSS_API_KEY';
export const MAX_INPUT_CHARS = 8_000;
export const UPSTREAM_TIMEOUT_MS = 60_000;
/** Upstream fails with a 502 above 100 voices per page. */
export const MAX_VOICE_LIMIT = 100;

export interface VercelRequest extends IncomingMessage {
  body?: unknown;
}

export const SPEECH_MODELS = new Set([
  'moss-tts-2.0-flash-preview',
  'moss-tts-2.0-flash-preview-2026-11-04',
  'moss-tts-2.0-pro-preview',
  'moss-tts-2.0-pro-preview-2026-12-15',
  'moss-tts-1.5-flash',
  'moss-tts-1.5-flash-2026-06-26',
  'moss-tts-1.0-pro',
  'moss-tts-1.0-pro-2026-02-07',
]);

const RESPONSE_FORMATS = new Set(['mp3', 'wav', 'pcm', 'flac', 'aac', 'opus']);
const DELIVERY_METHODS = new Set(['audio', 'url']);
const STREAM_FORMATS = new Set(['audio', 'sse']);

const VOICE_QUERY_PARAMS = new Set([
  'language',
  'accent',
  'gender',
  'age_range',
  'scene_tags',
  'style_tags',
  'tone',
  'keyword',
  'limit',
  'after',
]);

export function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

export function errorBody(code: string, message: string): unknown {
  return { error: { code, message, type: 'proxy_error', param: null } };
}

export function readBearerKey(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const key = match?.[1]?.trim();
  return key && key.length > 0 ? key : null;
}

export function getServerKey(): string | null {
  const key = process.env[MOSS_API_KEY_ENV];
  return key && key.trim().length > 0 ? key.trim() : null;
}

export function hasServerKey(): boolean {
  return getServerKey() !== null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toBuffer(chunk: unknown): Buffer {
  if (typeof chunk === 'string') return Buffer.from(chunk);
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  return Buffer.alloc(0);
}

export async function readJsonBody(req: VercelRequest): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return JSON.parse(req.body) as unknown;
    return req.body;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = toBuffer(chunk);
    size += buffer.length;
    if (size > 256 * 1024) throw new Error('Request body too large');
    chunks.push(buffer);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw.length > 0 ? (JSON.parse(raw) as unknown) : null;
}

export interface SpeechBody {
  model: string;
  input: string;
  voice_id: string;
  language?: string;
  response_format?: string;
  delivery_method?: string;
  stream?: boolean;
  stream_format?: string;
  expected_duration_sec?: number;
}

export type ValidationResult = { ok: true; body: SpeechBody } | { ok: false; error: string };

export function validateSpeechBody(raw: unknown): ValidationResult {
  if (!isRecord(raw)) return { ok: false, error: 'Body must be a JSON object.' };
  const allowed = new Set([
    'model',
    'input',
    'voice_id',
    'language',
    'response_format',
    'delivery_method',
    'stream',
    'stream_format',
    'expected_duration_sec',
  ]);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) {
      return { ok: false, error: `Unsupported field: ${key}.` };
    }
  }
  if (typeof raw.model !== 'string' || !SPEECH_MODELS.has(raw.model)) {
    return { ok: false, error: 'Unsupported model.' };
  }
  if (
    typeof raw.input !== 'string' ||
    raw.input.trim().length === 0 ||
    raw.input.length > MAX_INPUT_CHARS
  ) {
    return {
      ok: false,
      error: `input must be a non-empty string of at most ${MAX_INPUT_CHARS} characters.`,
    };
  }
  if (
    typeof raw.voice_id !== 'string' ||
    raw.voice_id.trim().length === 0 ||
    raw.voice_id.length > 200
  ) {
    return { ok: false, error: 'voice_id is required.' };
  }
  const body: SpeechBody = {
    model: raw.model,
    input: raw.input,
    voice_id: raw.voice_id.trim(),
  };
  if (raw.language !== undefined) {
    if (typeof raw.language !== 'string' || raw.language.length > 40) {
      return { ok: false, error: 'Invalid language.' };
    }
    body.language = raw.language;
  }
  if (raw.response_format !== undefined) {
    if (typeof raw.response_format !== 'string' || !RESPONSE_FORMATS.has(raw.response_format)) {
      return { ok: false, error: 'Unsupported response_format.' };
    }
    body.response_format = raw.response_format;
  }
  if (raw.delivery_method !== undefined) {
    if (typeof raw.delivery_method !== 'string' || !DELIVERY_METHODS.has(raw.delivery_method)) {
      return { ok: false, error: 'Unsupported delivery_method.' };
    }
    body.delivery_method = raw.delivery_method;
  }
  if (raw.stream !== undefined) {
    if (typeof raw.stream !== 'boolean') {
      return { ok: false, error: 'Invalid stream flag.' };
    }
    body.stream = raw.stream;
  }
  if (raw.stream_format !== undefined) {
    if (typeof raw.stream_format !== 'string' || !STREAM_FORMATS.has(raw.stream_format)) {
      return { ok: false, error: 'Unsupported stream_format.' };
    }
    body.stream_format = raw.stream_format;
  }
  if (raw.expected_duration_sec !== undefined) {
    if (
      typeof raw.expected_duration_sec !== 'number' ||
      !Number.isFinite(raw.expected_duration_sec) ||
      raw.expected_duration_sec <= 0
    ) {
      return { ok: false, error: 'Invalid expected_duration_sec.' };
    }
    body.expected_duration_sec = raw.expected_duration_sec;
  }
  return { ok: true, body };
}

export function buildVoicesQuery(rawUrl: string | undefined): URLSearchParams | null {
  const params = new URLSearchParams();
  if (!rawUrl) return params;
  const parsed = new URL(rawUrl, 'http://localhost');
  for (const [key, value] of parsed.searchParams) {
    if (!VOICE_QUERY_PARAMS.has(key)) return null;
    if (key === 'limit') {
      const limit = Number(value);
      if (!Number.isFinite(limit)) return null;
      params.append(key, String(Math.min(Math.max(Math.trunc(limit), 1), MAX_VOICE_LIMIT)));
      continue;
    }
    params.append(key, value);
  }
  return params;
}

export function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0]?.trim() ?? 'unknown';
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

const rateBuckets = new Map<string, { tokens: number; updated: number }>();

/** Simple per-IP token bucket used only when the deployment provides the key. */
export function checkSharedKeyRateLimit(ip: string, limitPerMinute = 60): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(ip) ?? { tokens: limitPerMinute, updated: now };
  const elapsed = now - bucket.updated;
  const refill = (elapsed / 60_000) * limitPerMinute;
  bucket.tokens = Math.min(limitPerMinute, bucket.tokens + refill);
  bucket.updated = now;
  if (bucket.tokens < 1) {
    rateBuckets.set(ip, bucket);
    return false;
  }
  bucket.tokens -= 1;
  rateBuckets.set(ip, bucket);
  return true;
}

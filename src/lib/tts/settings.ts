import type { StorageLike } from '../bookmarks.ts';
import { isMossModelKey, DEFAULT_MOSS_MODEL, type MossModelKey } from './moss/settings.ts';
import {
  DEFAULT_SPEECH_RATE,
  MAX_SPEECH_RATE,
  MIN_SPEECH_RATE,
  type SpeechEngineKind,
  type SpeechSettings,
} from './types.ts';

export const TTS_ENGINE_KEY = 'bot-tts-engine';
export const TTS_VOICE_KEY = 'bot-tts-voice';
export const TTS_RATE_KEY = 'bot-tts-rate';
export const TTS_AUTO_NEXT_KEY = 'bot-tts-auto-next';
export const TTS_MOSS_VOICE_KEY = 'bot-tts-moss-voice';
export const TTS_MOSS_MODEL_KEY = 'bot-tts-moss-model';
export const TTS_MOSS_KEY = 'bot-tts-moss-key';
export const TTS_CONTINUE_KEY = 'bot-tts-continue';

export const CONTINUE_MAX_AGE_MS = 60_000;

export interface SpeechStorage {
  local: StorageLike | null;
  session: StorageLike | null;
}

function read(storage: StorageLike | null | undefined, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function write(storage: StorageLike | null | undefined, key: string, value: string | null): void {
  if (!storage) return;
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode, quota); preferences are best-effort.
  }
}

export function clampRate(value: unknown): number {
  const rate = typeof value === 'number' ? value : Number.parseFloat(String(value));
  if (!Number.isFinite(rate)) return DEFAULT_SPEECH_RATE;
  return Math.min(MAX_SPEECH_RATE, Math.max(MIN_SPEECH_RATE, Math.round(rate * 10) / 10));
}

export function isSpeechEngineKind(value: unknown): value is SpeechEngineKind {
  return value === 'browser' || value === 'moss';
}

export function loadSpeechSettings(local: StorageLike | null | undefined): SpeechSettings {
  const engine = read(local, TTS_ENGINE_KEY);
  const voice = read(local, TTS_VOICE_KEY);
  const rate = read(local, TTS_RATE_KEY);
  const autoNext = read(local, TTS_AUTO_NEXT_KEY);
  return {
    engine: isSpeechEngineKind(engine) ? engine : 'browser',
    voiceUri: voice && voice.trim().length > 0 ? voice : null,
    rate: rate === null ? DEFAULT_SPEECH_RATE : clampRate(rate),
    autoNext: autoNext === 'on',
  };
}

export function saveEngine(local: StorageLike | null | undefined, engine: SpeechEngineKind): void {
  write(local, TTS_ENGINE_KEY, engine);
}

export function saveVoice(local: StorageLike | null | undefined, voiceUri: string | null): void {
  write(local, TTS_VOICE_KEY, voiceUri && voiceUri.trim().length > 0 ? voiceUri : null);
}

export function saveRate(local: StorageLike | null | undefined, rate: number): void {
  write(local, TTS_RATE_KEY, String(clampRate(rate)));
}

export function saveAutoNext(local: StorageLike | null | undefined, enabled: boolean): void {
  write(local, TTS_AUTO_NEXT_KEY, enabled ? 'on' : 'off');
}

export function loadMossVoice(local: StorageLike | null | undefined): string | null {
  const value = read(local, TTS_MOSS_VOICE_KEY);
  return value && value.trim().length > 0 ? value.trim() : null;
}

export function saveMossVoice(local: StorageLike | null | undefined, voiceId: string | null): void {
  write(local, TTS_MOSS_VOICE_KEY, voiceId && voiceId.trim().length > 0 ? voiceId.trim() : null);
}

export function loadMossModel(local: StorageLike | null | undefined): MossModelKey {
  const value = read(local, TTS_MOSS_MODEL_KEY);
  return isMossModelKey(value) ? value : DEFAULT_MOSS_MODEL;
}

export function saveMossModel(local: StorageLike | null | undefined, model: MossModelKey): void {
  write(local, TTS_MOSS_MODEL_KEY, model);
}

/**
 * The MOSS key lives in `sessionStorage` by default and in `localStorage` only
 * when the reader asked to remember it. It is never exported anywhere.
 */
export function loadMossKey(
  local: StorageLike | null | undefined,
  session: StorageLike | null | undefined
): string | null {
  const remembered = read(local, TTS_MOSS_KEY);
  if (remembered && remembered.trim().length > 0) return remembered.trim();
  const temporary = read(session, TTS_MOSS_KEY);
  if (temporary && temporary.trim().length > 0) return temporary.trim();
  return null;
}

export function hasRememberedMossKey(local: StorageLike | null | undefined): boolean {
  const remembered = read(local, TTS_MOSS_KEY);
  return Boolean(remembered && remembered.trim().length > 0);
}

export function saveMossKey(
  local: StorageLike | null | undefined,
  session: StorageLike | null | undefined,
  key: string | null,
  remember: boolean
): void {
  const trimmed = key && key.trim().length > 0 ? key.trim() : null;
  if (!trimmed) {
    forgetMossKey(local, session);
    return;
  }
  if (remember) {
    write(local, TTS_MOSS_KEY, trimmed);
    write(session, TTS_MOSS_KEY, null);
  } else {
    write(session, TTS_MOSS_KEY, trimmed);
    write(local, TTS_MOSS_KEY, null);
  }
}

export function forgetMossKey(
  local: StorageLike | null | undefined,
  session: StorageLike | null | undefined
): void {
  write(local, TTS_MOSS_KEY, null);
  write(session, TTS_MOSS_KEY, null);
}

export interface ContinueMarker {
  slug: string;
  at: number;
}

/**
 * One-shot marker written before navigating to the next page when
 * "Continue to the next message" is enabled. Consumed on the next page load so
 * a blocked attempt can never loop.
 */
export function armContinuation(
  session: StorageLike | null | undefined,
  slug: string,
  now: number = Date.now()
): void {
  write(session, TTS_CONTINUE_KEY, JSON.stringify({ slug, at: now } satisfies ContinueMarker));
}

export function clearContinuation(session: StorageLike | null | undefined): void {
  write(session, TTS_CONTINUE_KEY, null);
}

export function consumeContinuation(
  session: StorageLike | null | undefined,
  slug: string,
  now: number = Date.now(),
  maxAgeMs: number = CONTINUE_MAX_AGE_MS
): boolean {
  const raw = read(session, TTS_CONTINUE_KEY);
  if (!raw) return false;
  write(session, TTS_CONTINUE_KEY, null);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== 'object') return false;
  const marker = parsed as Partial<ContinueMarker>;
  if (marker.slug !== slug) return false;
  if (typeof marker.at !== 'number' || !Number.isFinite(marker.at)) return false;
  if (now - marker.at < 0 || now - marker.at > maxAgeMs) return false;
  return true;
}

export type SpeechStatus = 'idle' | 'playing' | 'paused';

export type SpeechEngineKind = 'browser' | 'moss';

export interface SpeechSegment {
  kind: 'block';
  /** Index into the ordered block list produced by `extractBlocks`. */
  blockIndex: number;
  /** Last block covered when consecutive blocks share one utterance. */
  blockEndIndex?: number;
  /** Exact text sent to the synthesizer. */
  text: string;
  /** First segment of its block (used by previous/next block). */
  isStart: boolean;
}

export type SpeechErrorCode =
  | 'not-allowed'
  | 'synthesis-failed'
  | 'synthesis-unavailable'
  | 'voice-unavailable'
  | 'language-unavailable'
  | 'audio-busy'
  | 'audio-hardware'
  | 'network'
  | 'text-too-long'
  | 'invalid-argument'
  | 'moss-key-missing'
  | 'moss-unauthorized'
  | 'moss-credits'
  | 'moss-rate-limited'
  | 'moss-unavailable'
  | 'moss-voice-not-found'
  | 'moss-invalid-response'
  | 'unknown';

export interface SpeechError {
  code: SpeechErrorCode;
  message: string;
  /** Optional recovery hint shown next to the alert. */
  action?: 'open-settings' | 'use-browser-voice';
}

export interface SpeechSettings {
  engine: SpeechEngineKind;
  voiceUri: string | null;
  rate: number;
  autoNext: boolean;
}

export const MIN_SPEECH_RATE = 0.5;
export const MAX_SPEECH_RATE = 2;
export const DEFAULT_SPEECH_RATE = 1;
export const MAX_UTTERANCE_CHARS = 160;
// MOSS accepts far more text, but one request has to finish inside the proxy's
// 60 s upstream timeout: ~600 characters stays well under it even when the
// service is slow, and still packs a whole message into a handful of requests.
export const MOSS_MAX_UTTERANCE_CHARS = 600;

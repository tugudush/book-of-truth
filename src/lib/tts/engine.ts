import {
  DEFAULT_SPEECH_RATE,
  MAX_SPEECH_RATE,
  MIN_SPEECH_RATE,
  type SpeechError,
  type SpeechErrorCode,
  type SpeechSegment,
  type SpeechStatus,
} from './types.ts';

export interface SpeechVoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

export interface SpeechSynthesisUtteranceLike {
  text: string;
  lang: string;
  rate: number;
  pitch: number;
  volume: number;
  voice: SpeechVoiceLike | null;
  onend: (() => void) | null;
  onerror: ((code: string | undefined) => void) | null;
  /** Optional: fired once the audio of this utterance becomes audible. */
  onstart?: (() => void) | null;
}

export interface SpeechSynthesisLike {
  speak(utterance: SpeechSynthesisUtteranceLike): void;
  cancel(): void;
  resume(): void;
  getVoices(): readonly SpeechVoiceLike[];
  /** Optional hint: synthesize these upcoming utterances ahead of time. */
  prefetch?(utterances: readonly SpeechSynthesisUtteranceLike[]): void;
  /**
   * Set by engines that synthesize over the network: `speak()` returns long
   * before any audio is audible, so the engine reports a buffering state until
   * the utterance reports `onstart`.
   */
  buffersAudio?: boolean;
}

export interface SpeechEngineOptions {
  synth: SpeechSynthesisLike;
  rate?: number;
  voice?: SpeechVoiceLike | null;
  language?: string;
  heartbeatMs?: number;
  startDelayMs?: number;
  onStatusChange?: (status: SpeechStatus) => void;
  onSegmentChange?: (segment: SpeechSegment | null) => void;
  onQueueEnd?: () => void;
  onError?: (error: SpeechError) => void;
  /** Reports that playback is waiting for audio that has not started yet. */
  onBufferingChange?: (buffering: boolean) => void;
  /** Fired once the current utterance actually starts playing. */
  onStarted?: () => void;
}

const DEFAULT_HEARTBEAT_MS = 10_000;
const DEFAULT_START_DELAY_MS = 0;
const DEFAULT_LANGUAGE = 'en-US';

export function clampSpeechRate(rate: number): number {
  if (!Number.isFinite(rate)) return DEFAULT_SPEECH_RATE;
  return Math.min(MAX_SPEECH_RATE, Math.max(MIN_SPEECH_RATE, rate));
}

export function mapSpeechErrorCode(raw: string | undefined): SpeechErrorCode {
  switch (raw) {
    case 'not-allowed':
    case 'synthesis-failed':
    case 'synthesis-unavailable':
    case 'voice-unavailable':
    case 'language-unavailable':
    case 'audio-busy':
    case 'audio-hardware':
    case 'network':
    case 'text-too-long':
    case 'invalid-argument':
    case 'moss-key-missing':
    case 'moss-unauthorized':
    case 'moss-credits':
    case 'moss-rate-limited':
    case 'moss-unavailable':
    case 'moss-voice-not-found':
    case 'moss-invalid-response':
      return raw;
    default:
      return 'unknown';
  }
}

export function describeSpeechError(code: SpeechErrorCode): string {
  switch (code) {
    case 'not-allowed':
      return 'Your browser blocked speech. Press play again.';
    case 'synthesis-failed':
    case 'synthesis-unavailable':
      return 'Speech synthesis failed in this browser.';
    case 'voice-unavailable':
    case 'language-unavailable':
      return 'The selected voice is not available. Try another voice.';
    case 'audio-busy':
    case 'audio-hardware':
    case 'network':
      return 'The speech engine is busy or unavailable. Try again.';
    case 'moss-key-missing':
      return 'Add a MOSS API key in Voice and speed settings to use MOSS AI.';
    case 'moss-unauthorized':
      return 'MOSS rejected the API key. Check the key in Voice and speed settings.';
    case 'moss-credits':
      return 'Your MOSS account has insufficient credits.';
    case 'moss-rate-limited':
      return 'MOSS rate limit reached. Try again in a moment, or switch to the browser voice.';
    case 'moss-unavailable':
      return 'MOSS AI is not available on this deployment. The browser voice still works.';
    case 'moss-voice-not-found':
      return 'The selected MOSS voice is not available. Pick another voice.';
    case 'moss-invalid-response':
      return 'MOSS returned audio this browser could not play. Try the browser voice.';
    default:
      return 'Unable to read this text aloud.';
  }
}

function groupKey(segment: SpeechSegment): number {
  return segment.blockIndex;
}

function sameVoice(a: SpeechVoiceLike | null, b: SpeechVoiceLike | null): boolean {
  if (a === null || b === null) return a === b;
  return a.voiceURI === b.voiceURI;
}

/**
 * Drives a speech adapter one utterance at a time. Browser quirks it guards
 * against:
 * - Chrome's ~15 second per-utterance cutoff (the caller chunks the text and a
 *   heartbeat calls `resume()` while playing).
 * - Chrome dropping `speak()` when it is called synchronously after `cancel()`
 *   (utterances start from a timer).
 * - Unreliable `pause()`/`resume()` (pause cancels and keeps the segment;
 *   resume re-speaks that segment).
 * - Late `end`/`error` callbacks from cancelled utterances (a generation
 *   counter is captured by every callback and checked before it acts).
 */
export class SpeechEngine {
  private readonly synth: SpeechSynthesisLike;
  private readonly language: string;
  private readonly heartbeatMs: number;
  private readonly startDelayMs: number;
  private readonly onStatusChange?: (status: SpeechStatus) => void;
  private readonly onSegmentChange?: (segment: SpeechSegment | null) => void;
  private readonly onQueueEnd?: () => void;
  private readonly onError?: (error: SpeechError) => void;
  private readonly onBufferingChange?: (buffering: boolean) => void;
  private readonly onStarted?: () => void;
  private segments: SpeechSegment[] = [];
  private index = 0;
  private status: SpeechStatus = 'idle';
  private buffering = false;
  private generation = 0;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private prefetchedAll = false;
  private rate: number;
  private voice: SpeechVoiceLike | null;
  private currentSegment: SpeechSegment | null = null;
  private disposed = false;

  constructor(options: SpeechEngineOptions) {
    this.synth = options.synth;
    this.language = options.language ?? DEFAULT_LANGUAGE;
    this.rate = clampSpeechRate(options.rate ?? DEFAULT_SPEECH_RATE);
    this.voice = options.voice ?? null;
    this.heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
    this.startDelayMs = options.startDelayMs ?? DEFAULT_START_DELAY_MS;
    this.onStatusChange = options.onStatusChange;
    this.onSegmentChange = options.onSegmentChange;
    this.onQueueEnd = options.onQueueEnd;
    this.onError = options.onError;
    this.onBufferingChange = options.onBufferingChange;
    this.onStarted = options.onStarted;
  }

  getStatus(): SpeechStatus {
    return this.status;
  }

  /** True while the engine waits for audio that has not started playing. */
  isBuffering(): boolean {
    return this.buffering;
  }

  getSegment(): SpeechSegment | null {
    return this.currentSegment;
  }

  load(segments: readonly SpeechSegment[]): void {
    if (this.disposed) return;
    // When the queue already finished on its own there is nothing to cancel;
    // skipping `synth.cancel()` avoids the Chrome cancel-then-speak hazard when
    // the same engine continues onto the next page.
    this.cancelPending(this.status !== 'idle');
    this.segments = [...segments];
    this.index = 0;
    this.setStatus('idle');
    this.emitSegment(null);
  }

  play(startIndex = 0): void {
    if (this.disposed || this.segments.length === 0) return;
    this.cancelPending(this.status !== 'idle');
    this.index = Math.min(Math.max(Math.trunc(startIndex), 0), this.segments.length - 1);
    this.setStatus('playing');
    this.startCurrent();
  }

  pause(): void {
    if (this.disposed || this.status !== 'playing') return;
    this.cancelPending();
    this.setStatus('paused');
  }

  resume(): void {
    if (this.disposed || this.status !== 'paused') return;
    this.setStatus('playing');
    this.startCurrent();
  }

  stop(): void {
    if (this.disposed) return;
    this.cancelPending();
    this.index = 0;
    this.setStatus('idle');
    this.emitSegment(null);
  }

  nextBlock(): void {
    this.jumpToBlock(1);
  }

  previousBlock(): void {
    this.jumpToBlock(-1);
  }

  setRate(rate: number): void {
    const next = clampSpeechRate(rate);
    if (next === this.rate) return;
    this.rate = next;
    this.restartCurrentIfPlaying();
  }

  setVoice(voice: SpeechVoiceLike | null): void {
    if (sameVoice(this.voice, voice)) return;
    this.voice = voice;
    this.restartCurrentIfPlaying();
  }

  dispose(): void {
    if (this.disposed) return;
    this.cancelPending();
    this.segments = [];
    this.index = 0;
    this.disposed = true;
    this.setStatus('idle');
    this.emitSegment(null);
  }

  private cancelPending(cancelSynth = true): void {
    this.generation += 1;
    this.prefetchedAll = false;
    if (this.startTimer !== null) {
      clearTimeout(this.startTimer);
      this.startTimer = null;
    }
    this.stopHeartbeat();
    this.setBuffering(false);
    if (cancelSynth) this.synth.cancel();
  }

  private startCurrent(): void {
    const segment = this.segments[this.index];
    if (!segment) {
      this.finish();
      return;
    }
    this.emitSegment(segment);
    const generation = this.generation;
    if (this.startTimer !== null) clearTimeout(this.startTimer);
    this.startTimer = setTimeout(() => {
      this.startTimer = null;
      if (generation !== this.generation) return;
      this.speakSegment(segment, generation);
    }, this.startDelayMs);
    this.startHeartbeat();
  }

  private describeUtterance(segment: SpeechSegment): SpeechSynthesisUtteranceLike {
    return {
      text: segment.text,
      lang: this.voice?.lang ?? this.language,
      rate: this.rate,
      pitch: 1,
      volume: 1,
      voice: this.voice,
      onend: null,
      onerror: null,
    };
  }

  private prefetchUpcoming(): void {
    if (!this.synth.prefetch) return;
    const upcoming = this.segments.slice(this.index + 1);
    if (upcoming.length === 0) return;
    this.synth.prefetch(upcoming.map((segment) => this.describeUtterance(segment)));
  }

  private speakSegment(segment: SpeechSegment, generation: number): void {
    const utterance: SpeechSynthesisUtteranceLike = {
      ...this.describeUtterance(segment),
      onstart: () => {
        if (generation !== this.generation) return;
        this.setBuffering(false);
        this.onStarted?.();
        // Prefetch starts once the current audio is playing, not while it is
        // still being synthesized: the adapter shares one upstream budget, so
        // an earlier request would only slow the current one down.
        if (!this.prefetchedAll) {
          this.prefetchedAll = true;
          this.prefetchUpcoming();
        }
      },
      onend: () => {
        if (generation !== this.generation) return;
        this.handleEnd();
      },
      onerror: (code) => {
        if (generation !== this.generation) return;
        this.handleError(code);
      },
    };
    if (this.synth.buffersAudio) this.setBuffering(true);
    this.synth.speak(utterance);
  }

  private handleEnd(): void {
    this.stopHeartbeat();
    this.setBuffering(false);
    const next = this.segments[this.index + 1];
    if (!next) {
      this.finish();
      return;
    }
    this.index += 1;
    this.startCurrent();
  }

  private finish(): void {
    this.stopHeartbeat();
    this.setBuffering(false);
    this.index = 0;
    this.setStatus('idle');
    this.emitSegment(null);
    this.onQueueEnd?.();
  }

  private handleError(raw: string | undefined): void {
    this.cancelPending();
    this.index = 0;
    this.setStatus('idle');
    this.emitSegment(null);
    // `interrupted`/`canceled` mean the browser stopped the utterance itself
    // (tab hidden, another speech started); end quietly rather than alerting.
    if (raw === 'interrupted' || raw === 'canceled') return;
    const code = mapSpeechErrorCode(raw);
    this.onError?.({ code, message: describeSpeechError(code) });
  }

  private jumpToBlock(direction: -1 | 1): void {
    if (this.disposed || this.status === 'idle') return;
    const current = this.segments[this.index];
    if (!current) return;
    const currentGroup = groupKey(current);
    let target = -1;
    if (direction === 1) {
      for (let i = this.index + 1; i < this.segments.length; i += 1) {
        const segment = this.segments[i];
        if (segment && segment.isStart && groupKey(segment) > currentGroup) {
          target = i;
          break;
        }
      }
    } else {
      for (let i = this.index - 1; i >= 0; i -= 1) {
        const segment = this.segments[i];
        if (segment && segment.isStart && groupKey(segment) < currentGroup) {
          target = i;
          break;
        }
      }
      if (target === -1) {
        const restart = this.segments.findIndex(
          (segment) => segment.isStart && groupKey(segment) === currentGroup
        );
        target = restart >= 0 ? restart : 0;
      }
    }
    if (target === -1) return;
    this.cancelPending();
    this.index = target;
    const segment = this.segments[target];
    if (!segment) return;
    this.emitSegment(segment);
    if (this.status === 'playing') this.startCurrent();
  }

  private restartCurrentIfPlaying(): void {
    if (this.disposed || this.status !== 'playing') return;
    if (this.segments.length === 0) return;
    this.cancelPending();
    this.startCurrent();
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => {
      if (this.status !== 'playing') return;
      this.synth.resume();
    }, this.heartbeatMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeat !== null) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  private setStatus(status: SpeechStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.onStatusChange?.(status);
  }

  private setBuffering(buffering: boolean): void {
    if (this.buffering === buffering) return;
    this.buffering = buffering;
    this.onBufferingChange?.(buffering);
  }

  private emitSegment(segment: SpeechSegment | null): void {
    if (this.currentSegment === segment) return;
    this.currentSegment = segment;
    this.onSegmentChange?.(segment);
  }
}

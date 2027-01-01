import {
  SpeechEngine,
  clampSpeechRate,
  type SpeechEngineOptions,
  type SpeechSynthesisLike,
  type SpeechSynthesisUtteranceLike,
} from '../engine.ts';
import { audioCacheKey, type MossAudioCache } from './cache.ts';
import { isMossAbortError, MossTtsError, type MossClientLike } from './client.ts';
import { MOSS_LANGUAGE, MOSS_MAX_CONCURRENT, type MossModelId } from './settings.ts';

export interface MossAudioLike {
  src: string;
  playbackRate: number;
  preservesPitch?: boolean;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play(): Promise<void> | void;
  pause(): void;
}

export type MossAudioFactory = () => MossAudioLike;

export interface MossAdapterOptions {
  client: MossClientLike;
  cache: MossAudioCache;
  model: MossModelId;
  defaultVoiceId: string;
  audioFactory?: MossAudioFactory;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
  maxConcurrent?: number;
}

export interface MossSpeechAdapter extends SpeechSynthesisLike {
  prefetch(utterances: readonly SpeechSynthesisUtteranceLike[]): void;
  dispose(): void;
}

interface InFlightEntry {
  promise: Promise<Blob>;
  controller: AbortController;
}

interface PrefetchItem {
  key: string;
  voiceId: string;
  text: string;
}

function defaultAudioFactory(): MossAudioLike {
  const element = new Audio();
  let endedHandler: (() => void) | null = null;
  let errorHandler: (() => void) | null = null;
  element.onended = () => endedHandler?.();
  element.onerror = () => errorHandler?.();
  return {
    get src(): string {
      return element.src;
    },
    set src(value: string) {
      element.src = value;
    },
    get playbackRate(): number {
      return element.playbackRate;
    },
    set playbackRate(value: number) {
      element.playbackRate = value;
    },
    get preservesPitch(): boolean {
      return element.preservesPitch;
    },
    set preservesPitch(value: boolean) {
      element.preservesPitch = value;
    },
    get onended(): (() => void) | null {
      return endedHandler;
    },
    set onended(handler: (() => void) | null) {
      endedHandler = handler;
    },
    get onerror(): (() => void) | null {
      return errorHandler;
    },
    set onerror(handler: (() => void) | null) {
      errorHandler = handler;
    },
    play: () => element.play(),
    pause: () => element.pause(),
  };
}

function defaultCreateObjectUrl(blob: Blob): string {
  return URL.createObjectURL(blob);
}

function defaultRevokeObjectUrl(url: string): void {
  URL.revokeObjectURL(url);
}

export function createMossSpeechAdapter(options: MossAdapterOptions): MossSpeechAdapter {
  const { client, cache, model, defaultVoiceId, maxConcurrent = MOSS_MAX_CONCURRENT } = options;
  const audioFactory = options.audioFactory ?? defaultAudioFactory;
  const createObjectUrl = options.createObjectUrl ?? defaultCreateObjectUrl;
  const revokeObjectUrl = options.revokeObjectUrl ?? defaultRevokeObjectUrl;
  const language = MOSS_LANGUAGE;

  const inFlight = new Map<string, InFlightEntry>();
  const prefetchQueue: PrefetchItem[] = [];
  const prefetchSeen = new Set<string>();
  const keyCache = new Map<string, Promise<string>>();
  let prefetchChecks = 0;
  let prefetchActive = 0;
  let requestSeq = 0;
  let prefetchSeq = 0;
  let currentAudio: MossAudioLike | null = null;
  let currentUrl: string | null = null;
  let disposed = false;

  function cacheKeyFor(voiceId: string, text: string): Promise<string> {
    const id = `${voiceId}\u0000${text}`;
    const existing = keyCache.get(id);
    if (existing) return existing;
    const pending = audioCacheKey({ model, voiceId, language, text });
    keyCache.set(id, pending);
    return pending;
  }

  /**
   * Drops the current audio element. Every segment plays on a fresh element so
   * a late `error`/`ended` event from a replaced source can never reach the
   * handlers of the next segment.
   */
  function disposeAudio(): void {
    const audio = currentAudio;
    currentAudio = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
      } catch {
        // Some environments throw when pausing an unloaded element.
      }
    }
    const url = currentUrl;
    currentUrl = null;
    if (url !== null) {
      try {
        revokeObjectUrl(url);
      } catch {
        // Revoking a stale URL must never break playback.
      }
    }
  }

  function startSynthesis(key: string, voiceId: string, text: string): InFlightEntry {
    const existing = inFlight.get(key);
    if (existing) return existing;
    const controller = new AbortController();
    const promise = (async () => {
      try {
        const cached = await cache.get(key);
        if (cached) return cached;
        const blob = await client.synthesize({
          text,
          voiceId,
          model,
          language,
          signal: controller.signal,
        });
        // Caching is best-effort: a slow or wedged IndexedDB must not delay
        // playback. The memory layer is filled synchronously.
        void cache.put(key, blob).catch(() => {});
        return blob;
      } finally {
        inFlight.delete(key);
        pumpPrefetch();
      }
    })();
    const entry: InFlightEntry = { promise, controller };
    inFlight.set(key, entry);
    return entry;
  }

  function pumpPrefetch(): void {
    if (disposed) return;
    // Only prefetch requests count here, so an on-demand `speak()` can run on
    // top of them without being blocked by the prefetch limit.
    while (prefetchChecks + prefetchActive < maxConcurrent && prefetchQueue.length > 0) {
      const item = prefetchQueue.shift();
      if (!item) return;
      if (inFlight.has(item.key)) continue;
      const generation = prefetchSeq;
      prefetchChecks += 1;
      void cache.get(item.key).then((cached) => {
        if (disposed || generation !== prefetchSeq) return;
        prefetchChecks -= 1;
        if (cached || inFlight.has(item.key)) {
          pumpPrefetch();
          return;
        }
        prefetchActive += 1;
        void startSynthesis(item.key, item.voiceId, item.text)
          .promise.catch(() => {
            // Prefetch failures are retried when the segment actually speaks.
            if (generation === prefetchSeq) prefetchSeen.delete(item.key);
          })
          .finally(() => {
            if (generation !== prefetchSeq) return;
            prefetchActive -= 1;
            pumpPrefetch();
          });
      });
    }
  }

  function abortAll(): void {
    prefetchSeq += 1;
    for (const entry of inFlight.values()) entry.controller.abort();
    inFlight.clear();
    prefetchQueue.length = 0;
    prefetchSeen.clear();
    prefetchChecks = 0;
    prefetchActive = 0;
  }

  function playBlob(blob: Blob, utterance: SpeechSynthesisUtteranceLike, requestId: number): void {
    if (requestId !== requestSeq || disposed) return;
    disposeAudio();
    const audio = audioFactory();
    const url = createObjectUrl(blob);
    currentAudio = audio;
    currentUrl = url;
    audio.src = url;
    audio.playbackRate = clampSpeechRate(utterance.rate);
    audio.preservesPitch = true;
    const detach = () => {
      audio.onended = null;
      audio.onerror = null;
    };
    audio.onended = () => {
      if (requestId !== requestSeq) return;
      detach();
      utterance.onend?.();
    };
    audio.onerror = () => {
      if (requestId !== requestSeq) return;
      detach();
      utterance.onerror?.('synthesis-failed');
    };
    try {
      Promise.resolve(audio.play())
        .then(() => {
          if (requestId !== requestSeq || disposed) return;
          utterance.onstart?.();
        })
        .catch((error: unknown) => {
          if (requestId !== requestSeq) return;
          detach();
          const name =
            typeof error === 'object' && error !== null && 'name' in error
              ? (error as { name?: unknown }).name
              : undefined;
          utterance.onerror?.(name === 'NotAllowedError' ? 'not-allowed' : 'synthesis-failed');
        });
    } catch {
      if (requestId === requestSeq) {
        detach();
        utterance.onerror?.('synthesis-failed');
      }
    }
  }

  function cancel(): void {
    requestSeq += 1;
    disposeAudio();
    abortAll();
  }

  function dispose(): void {
    if (disposed) return;
    cancel();
    disposed = true;
  }

  return {
    /** MOSS synthesizes over the network, so audio starts well after `speak()`. */
    buffersAudio: true,

    speak(utterance: SpeechSynthesisUtteranceLike): void {
      if (disposed) return;
      const requestId = ++requestSeq;
      disposeAudio();
      const voiceId = utterance.voice?.voiceURI ?? defaultVoiceId;
      void (async () => {
        try {
          const key = await cacheKeyFor(voiceId, utterance.text);
          if (requestId !== requestSeq || disposed) return;
          const entry = startSynthesis(key, voiceId, utterance.text);
          const blob = await entry.promise;
          if (requestId !== requestSeq || disposed) return;
          playBlob(blob, utterance, requestId);
        } catch (error) {
          if (requestId !== requestSeq || disposed) return;
          if (isMossAbortError(error)) return;
          const code = error instanceof MossTtsError ? error.code : 'network';
          utterance.onerror?.(code);
        }
      })();
    },

    cancel,

    resume(): void {
      // HTMLAudioElement playback does not need the engine's heartbeat.
    },

    getVoices() {
      return [];
    },

    prefetch(utterances: readonly SpeechSynthesisUtteranceLike[]): void {
      if (disposed || utterances.length === 0) return;
      const generation = prefetchSeq;
      // Audio-cache keys are hashed asynchronously (WebCrypto worker threads).
      // Resolving them all before enqueueing keeps prefetch order equal to
      // reading order instead of digest completion order.
      const items = utterances.map((utterance) => {
        const voiceId = utterance.voice?.voiceURI ?? defaultVoiceId;
        const text = utterance.text;
        return cacheKeyFor(voiceId, text).then((key) => ({ key, voiceId, text }));
      });
      void Promise.all(items).then((resolvedItems) => {
        if (disposed || generation !== prefetchSeq) return;
        for (const item of resolvedItems) {
          if (prefetchSeen.has(item.key) || inFlight.has(item.key)) continue;
          prefetchSeen.add(item.key);
          prefetchQueue.push(item);
        }
        pumpPrefetch();
      });
    },

    dispose,
  };
}

export interface MossEngineOptions extends Omit<SpeechEngineOptions, 'synth'> {
  client: MossClientLike;
  cache: MossAudioCache;
  model: MossModelId;
  defaultVoiceId: string;
  audioFactory?: MossAudioFactory;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
  maxConcurrent?: number;
}

export interface MossSpeechEngine {
  engine: SpeechEngine;
  adapter: MossSpeechAdapter;
}

export function createMossSpeechEngine(options: MossEngineOptions): MossSpeechEngine {
  const {
    client,
    cache,
    model,
    defaultVoiceId,
    audioFactory,
    createObjectUrl,
    revokeObjectUrl,
    maxConcurrent,
    ...engineOptions
  } = options;
  const adapter = createMossSpeechAdapter({
    client,
    cache,
    model,
    defaultVoiceId,
    audioFactory,
    createObjectUrl,
    revokeObjectUrl,
    maxConcurrent,
  });
  const engine = new SpeechEngine({ ...engineOptions, synth: adapter });
  return { engine, adapter };
}

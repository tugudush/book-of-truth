import type { StorageLike } from '../bookmarks.ts';
import { createBrowserSpeechEngine, isSpeechSupported } from './browser.ts';
import {
  SpeechEngine,
  clampSpeechRate,
  describeSpeechError,
  type SpeechEngineOptions,
} from './engine.ts';
import { extractBlocks, type SpeechBlock, type SpeechTextRange } from './extract.ts';
import type { Highlighter } from './highlight.ts';
import { buildBlockSegments } from './segments.ts';
import {
  forgetMossKey as clearMossKey,
  hasRememberedMossKey,
  loadMossKey,
  loadMossModel,
  loadMossVoice,
  loadSpeechSettings,
  saveAutoNext,
  saveEngine,
  saveMossModel,
  saveMossKey,
  saveMossVoice,
  saveRate,
  saveVoice,
  type SpeechStorage,
} from './settings.ts';
import {
  DEFAULT_SPEECH_RATE,
  MAX_UTTERANCE_CHARS,
  MOSS_MAX_UTTERANCE_CHARS,
  type SpeechEngineKind,
  type SpeechError,
  type SpeechErrorCode,
  type SpeechSegment,
  type SpeechSettings,
  type SpeechStatus,
} from './types.ts';
import { pickVoice, sortVoices, type VoiceLike } from './voices.ts';
import { createMossSpeechEngine, type MossEngineOptions } from './moss/adapter.ts';
import { createMossAudioCache, type MossAudioCache } from './moss/cache.ts';
import { MossTtsClient, MossTtsError, type MossClientLike, type MossVoice } from './moss/client.ts';
import {
  DEFAULT_MOSS_VOICE_FILTER,
  toMossVoiceQuery,
  type MossVoiceFilter,
} from './moss/voiceFilters.ts';
import {
  MOSS_AUTO_START_TIMEOUT_MS,
  MOSS_AUTO_VOICE_IDS,
  MOSS_AUTO_VOICE_NAMES,
  MOSS_MODELS,
  type MossModelKey,
} from './moss/settings.ts';
import { isMossSupported } from './moss/support.ts';
import { mossVoiceToSpeechVoice, pickMossVoice } from './moss/voices.ts';
import { detectMessageSender } from './speaker.ts';

export interface SpeechControllerState {
  supported: boolean;
  status: SpeechStatus;
  buffering: boolean;
  engine: SpeechEngineKind;
  activeBlockIndex: number | null;
  activeBlockEndIndex: number | null;
  blockCount: number;
  rate: number;
  autoNext: boolean;
  error: SpeechError | null;
  browserVoices: VoiceLike[];
  browserVoiceUri: string | null;
  mossKeyPresent: boolean;
  mossRemember: boolean;
  mossServerKey: boolean;
  mossModel: MossModelKey;
  mossVoiceId: string | null;
  mossVoices: MossVoice[];
  mossVoicesLoading: boolean;
  mossVoicesError: string | null;
  mossVoicesHasMore: boolean;
  mossFilter: MossVoiceFilter;
  continueBlocked: boolean;
  nextHref: string | null;
}

export interface SpeechControllerPage {
  /** Current page slug, used to match the pending continuation. */
  slug: string;
  /** Next page in archive order; `null` on the last page. */
  next: { href: string; slug: string } | null;
  /** Extracts the page's speakable blocks from the live DOM. */
  extract: () => SpeechBlock[];
}

export interface SpeechControllerOptions {
  /** Current page slug, used to match the pending continuation. */
  slug: string;
  /** Next page in archive order; `null` on the last page. */
  next: { href: string; slug: string } | null;
  /** Extracts the page's speakable blocks from the live DOM. */
  extract: () => SpeechBlock[];
  storage: SpeechStorage;
  settings?: SpeechSettings;
  proxyBase?: string;
  highlighter?: Highlighter;
  browserSupported?: () => boolean;
  createBrowserEngine?: (options: Omit<SpeechEngineOptions, 'synth'>) => SpeechEngine;
  createMossEngine?: (options: MossEngineOptions) => SpeechEngine;
  client?: MossClientLike;
  cache?: MossAudioCache;
  readBrowserVoices?: () => VoiceLike[];
  subscribeVoicesChanged?: (cb: () => void) => () => void;
  onState?: (state: SpeechControllerState) => void;
  onBlockChange?: (block: SpeechBlock | null) => void;
  onNavigate?: (href: string) => void;
  now?: () => number;
  autoStartTimeoutMs?: number;
}

const DEFAULT_AUTO_START_TIMEOUT_MS = 2500;

const NOOP_HIGHLIGHTER: Highlighter = {
  show() {},
  clear() {},
  dispose() {},
};

function defaultReadBrowserVoices(): VoiceLike[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return Array.from(window.speechSynthesis.getVoices()).map((voice) => ({
    voiceURI: voice.voiceURI,
    name: voice.name,
    lang: voice.lang,
    localService: voice.localService,
    default: voice.default,
  }));
}

function defaultSubscribeVoicesChanged(cb: () => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return () => {};
  const synth = window.speechSynthesis;
  const handler = () => cb();
  if (typeof synth.addEventListener === 'function') {
    synth.addEventListener('voiceschanged', handler);
  } else {
    synth.onvoiceschanged = handler;
  }
  const timer = setTimeout(handler, 250);
  return () => {
    clearTimeout(timer);
    if (typeof synth.removeEventListener === 'function') {
      synth.removeEventListener('voiceschanged', handler);
    } else if (synth.onvoiceschanged === handler) {
      synth.onvoiceschanged = null;
    }
  };
}

function errorAction(code: SpeechErrorCode): SpeechError['action'] {
  if (
    code === 'moss-key-missing' ||
    code === 'moss-unauthorized' ||
    code === 'moss-voice-not-found'
  ) {
    return 'open-settings';
  }
  if (
    code === 'network' ||
    code === 'moss-invalid-response' ||
    code === 'moss-unavailable' ||
    code === 'moss-rate-limited'
  ) {
    return 'use-browser-voice';
  }
  return undefined;
}

function extractFromDom(roots: readonly Element[]): SpeechBlock[] {
  return extractBlocks(roots as unknown as Parameters<typeof extractBlocks>[0]);
}

export { extractFromDom };

export class SpeechController {
  private readonly options: SpeechControllerOptions;
  private readonly local: StorageLike | null;
  private readonly session: StorageLike | null;
  private readonly highlighter: Highlighter;
  private state: SpeechControllerState;
  private pageSlug: string;
  private pageNext: { href: string; slug: string } | null;
  private extractPage: () => SpeechBlock[];
  private pendingContinuation: string | null = null;
  private blocks: SpeechBlock[] | null = null;
  private engine: SpeechEngine | null = null;
  private engineKind: SpeechEngineKind | null = null;
  private client: MossClientLike | null = null;
  private cache: MossAudioCache | null = null;
  private mossConfigLoaded = false;
  private mossNextCursor: string | null = null;
  private latchedMossVoiceId: string | null = null;
  private pageAutoVoice: MossVoice | null = null;
  private playSeq = 0;
  private mossVoicesRequest = 0;
  private mossVoicesAbort: AbortController | null = null;
  private autoAttempt = false;
  private started = false;
  private autoWatchdog: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeVoices: (() => void) | null = null;
  private disposed = false;

  constructor(options: SpeechControllerOptions) {
    this.options = options;
    this.local = options.storage.local;
    this.session = options.storage.session;
    this.highlighter = options.highlighter ?? NOOP_HIGHLIGHTER;
    this.pageSlug = options.slug;
    this.pageNext = options.next;
    this.extractPage = options.extract;
    const settings = options.settings ?? loadSpeechSettings(this.local);
    const browserSupported = options.browserSupported ?? isSpeechSupported;
    const supported = browserSupported() || isMossSupported();
    this.state = {
      supported,
      status: 'idle',
      buffering: false,
      engine: settings.engine,
      activeBlockIndex: null,
      activeBlockEndIndex: null,
      blockCount: 0,
      rate: settings.rate,
      autoNext: settings.autoNext,
      error: null,
      browserVoices: [],
      browserVoiceUri: settings.voiceUri,
      mossKeyPresent: false,
      mossRemember: false,
      mossServerKey: false,
      mossModel: loadMossModel(this.local),
      mossVoiceId: loadMossVoice(this.local),
      mossVoices: [],
      mossVoicesLoading: false,
      mossVoicesError: null,
      mossVoicesHasMore: false,
      mossFilter: { ...DEFAULT_MOSS_VOICE_FILTER },
      continueBlocked: false,
      nextHref: options.next?.href ?? null,
    };
    const key = loadMossKey(this.local, this.session);
    this.state.mossKeyPresent = key !== null;
    this.state.mossRemember = hasRememberedMossKey(this.local);
    this.refreshBrowserVoices();
    const subscribe = options.subscribeVoicesChanged ?? defaultSubscribeVoicesChanged;
    this.unsubscribeVoices = subscribe(() => this.refreshBrowserVoices());
    if (this.state.engine === 'moss') void this.fetchMossConfig();
  }

  getState(): SpeechControllerState {
    return this.state;
  }

  private emit(): void {
    this.options.onState?.(this.state);
  }

  private setError(error: SpeechError): void {
    this.state.error = { ...error, action: error.action ?? errorAction(error.code) };
    this.emit();
  }

  private errorFor(code: SpeechErrorCode): SpeechError {
    return { code, message: describeSpeechError(code) };
  }

  private refreshBrowserVoices(): void {
    const read = this.options.readBrowserVoices ?? defaultReadBrowserVoices;
    try {
      this.state.browserVoices = sortVoices(read());
    } catch {
      this.state.browserVoices = [];
    }
    this.emit();
  }

  private getClient(): MossClientLike {
    if (!this.client) {
      this.client = this.options.client ?? new MossTtsClient({ baseUrl: this.options.proxyBase });
    }
    return this.client;
  }

  private getCache(): MossAudioCache {
    if (!this.cache) {
      this.cache = this.options.cache ?? createMossAudioCache();
    }
    return this.cache;
  }

  private async fetchMossConfig(): Promise<void> {
    try {
      const config = await this.getClient().fetchConfig();
      this.mossConfigLoaded = true;
      if (this.state.mossServerKey !== config.serverKey) {
        this.state.mossServerKey = config.serverKey;
        this.emit();
      }
    } catch {
      // Proxy unreachable; MOSS stays unavailable and the browser engine still works.
    }
  }

  private async ensureMossReady(): Promise<boolean> {
    const key = loadMossKey(this.local, this.session);
    if (key) {
      this.state.mossKeyPresent = true;
      this.getClient().setApiKey(key);
      return true;
    }
    this.state.mossKeyPresent = false;
    if (!this.mossConfigLoaded) await this.fetchMossConfig();
    if (this.state.mossServerKey) {
      this.getClient().setApiKey(null);
      return true;
    }
    this.setError(this.errorFor('moss-key-missing'));
    return false;
  }

  private resolveMossVoice(): MossVoice | null {
    if (!this.state.mossVoiceId && this.pageAutoVoice) return this.pageAutoVoice;
    const picked = pickMossVoice(
      this.state.mossVoices,
      this.state.mossVoiceId ?? this.latchedMossVoiceId
    );
    if (picked) {
      if (!this.state.mossVoiceId) this.latchedMossVoiceId = picked.id;
      return picked;
    }
    if (this.state.mossVoiceId) {
      return {
        id: this.state.mossVoiceId,
        name: this.state.mossVoiceId,
        language: 'en-US',
        tags: [],
        voiceTags: [],
      };
    }
    return null;
  }

  private ensureBlocks(): SpeechBlock[] {
    if (!this.blocks) {
      this.blocks = this.extractPage();
      this.state.blockCount = this.blocks.length;
    }
    return this.blocks;
  }

  /**
   * In MOSS "Automatic" mode (no explicit voice id), pick the sender's voice
   * by fixed voice ID: Iona for Mary, and Osric for Jesus plus every message
   * whose sender cannot be mapped. The IDs work directly without loading the
   * dropdown's voice list first.
   */
  private resolveAutoVoiceForPage(): MossVoice | null {
    if (this.state.mossVoiceId) return null;
    let sender: 'jesus' | 'mary' = 'jesus';
    try {
      sender = detectMessageSender(this.ensureBlocks()) ?? 'jesus';
    } catch {
      sender = 'jesus';
    }
    const id = MOSS_AUTO_VOICE_IDS[sender];
    const loaded = this.state.mossVoices.find((voice) => voice.id === id);
    if (loaded) return loaded;
    return {
      id,
      name: MOSS_AUTO_VOICE_NAMES[sender],
      language: 'en-US',
      tags: [],
      voiceTags: [],
    };
  }

  /**
   * Switches the controller to the page that is now mounted. The engine is
   * reused as-is: when the previous page ended with "Continue to the next
   * message" enabled, the pending continuation starts playback immediately on
   * the same engine (no dispose, no cancel). Otherwise any playback from the
   * previous page is stopped and the new page's blocks are extracted.
   */
  setPage(page: SpeechControllerPage): void {
    if (this.disposed) return;
    this.playSeq += 1;
    const continuing = this.pendingContinuation === page.slug;
    this.pageSlug = page.slug;
    this.pageNext = page.next;
    this.extractPage = page.extract;
    this.blocks = null;
    this.pageAutoVoice = null;
    this.state.blockCount = 0;
    this.state.nextHref = page.next?.href ?? null;
    this.state.error = null;
    this.state.continueBlocked = false;
    this.pendingContinuation = null;

    if (!continuing && this.state.status !== 'idle') {
      this.stop();
    } else if (!continuing) {
      this.state.activeBlockIndex = null;
      this.state.activeBlockEndIndex = null;
      this.highlighter.clear();
    }

    try {
      this.ensureBlocks();
    } catch {
      this.blocks = null;
      this.state.blockCount = 0;
    }

    this.emit();
    if (continuing) void this.play(0, { auto: true });
  }

  /**
   * Stops playback when a page unmounts for a manual navigation. When the
   * queue ended with auto-next, the pending continuation belongs to the next
   * page, so keep the engine intact until that page registers.
   */
  clearPage(slug: string): void {
    if (this.disposed || this.pageSlug !== slug) return;
    this.pageSlug = '';
    this.playSeq += 1;
    if (this.pendingContinuation !== null) {
      this.blocks = null;
      this.state.blockCount = 0;
      this.state.activeBlockIndex = null;
      this.state.activeBlockEndIndex = null;
      return;
    }
    this.stop();
    this.pageNext = null;
    this.extractPage = () => [];
    this.blocks = null;
    this.state.blockCount = 0;
    this.state.nextHref = null;
    this.emit();
  }

  private ensureEngine(): SpeechEngine {
    if (this.engine && this.engineKind === this.state.engine) return this.engine;
    this.disposeEngine();
    const callbacks = {
      onStatusChange: this.handleStatus,
      onSegmentChange: this.handleSegment,
      onQueueEnd: this.handleQueueEnd,
      onError: this.handleError,
      onBufferingChange: this.handleBuffering,
      onStarted: this.handleStarted,
    };
    if (this.state.engine === 'moss') {
      const voice = this.resolveMossVoice();
      const client = this.getClient();
      client.setApiKey(loadMossKey(this.local, this.session));
      const factory =
        this.options.createMossEngine ??
        ((options: MossEngineOptions) => createMossSpeechEngine(options).engine);
      this.engine = factory({
        client,
        cache: this.getCache(),
        model: MOSS_MODELS[this.state.mossModel],
        defaultVoiceId: voice?.id ?? '',
        voice: voice ? mossVoiceToSpeechVoice(voice) : null,
        rate: this.state.rate,
        ...callbacks,
      });
      this.engineKind = 'moss';
    } else {
      const voice = pickVoice(this.state.browserVoices, this.state.browserVoiceUri);
      const factory = this.options.createBrowserEngine ?? createBrowserSpeechEngine;
      this.engine = factory({ voice, rate: this.state.rate, ...callbacks });
      this.engineKind = 'browser';
    }
    return this.engine;
  }

  private disposeEngine(): void {
    if (this.engine) {
      this.engine.dispose();
      this.engine = null;
    }
    this.engineKind = null;
  }

  private clearAutoWatchdog(): void {
    if (this.autoWatchdog !== null) {
      clearTimeout(this.autoWatchdog);
      this.autoWatchdog = null;
    }
  }

  private startAutoWatchdog(): void {
    this.clearAutoWatchdog();
    const timeout =
      this.options.autoStartTimeoutMs ??
      (this.state.engine === 'moss' ? MOSS_AUTO_START_TIMEOUT_MS : DEFAULT_AUTO_START_TIMEOUT_MS);
    this.autoWatchdog = setTimeout(() => {
      this.autoWatchdog = null;
      if (!this.autoAttempt || this.started) return;
      this.autoAttempt = false;
      this.engine?.stop();
      this.state.continueBlocked = true;
      this.emit();
    }, timeout);
  }

  async play(startBlock = 0, options: { auto?: boolean } = {}): Promise<void> {
    if (this.disposed || !this.state.supported) return;
    const playId = ++this.playSeq;
    if (!options.auto) {
      this.state.continueBlocked = false;
      this.pendingContinuation = null;
    }
    if (this.state.engine === 'moss') {
      const ready = await this.ensureMossReady();
      if (this.disposed || playId !== this.playSeq || !ready) return;
      this.pageAutoVoice = this.resolveAutoVoiceForPage();
      if (!this.resolveMossVoice()) {
        await this.loadMossVoices(true);
        if (this.disposed || playId !== this.playSeq) return;
        if (!this.resolveMossVoice()) {
          this.setError(this.errorFor('moss-voice-not-found'));
          return;
        }
      }
    }
    if (this.disposed || playId !== this.playSeq) return;
    if (this.state.error) this.state.error = null;
    const blocks = this.ensureBlocks();
    const moss = this.state.engine === 'moss';
    const maxChars = moss ? MOSS_MAX_UTTERANCE_CHARS : MAX_UTTERANCE_CHARS;
    // MOSS bills and round-trips per utterance, so consecutive paragraphs share
    // one request up to the limit. Starting from a block always begins a segment
    // there, so "read from paragraph N" starts exactly at that paragraph.
    const segments = buildBlockSegments(blocks, maxChars, {
      packBlocks: moss,
      startBlockIndex: startBlock,
    });
    if (segments.length === 0) return;
    const engine = this.ensureEngine();
    engine.load(segments);
    // `load()` puts the engine into idle, so setting the voice here updates
    // reused engines on auto-next without restarting the previous page.
    if (moss) {
      const voice = this.resolveMossVoice();
      engine.setVoice(voice ? mossVoiceToSpeechVoice(voice) : null);
    }
    let index = segments.findIndex(
      (segment) => segment.blockIndex === startBlock && segment.isStart
    );
    if (index === -1) {
      index = segments.findIndex(
        (segment) =>
          segment.blockIndex <= startBlock &&
          startBlock <= (segment.blockEndIndex ?? segment.blockIndex)
      );
    }
    if (index === -1) index = 0;
    this.autoAttempt = options.auto === true;
    this.started = false;
    engine.play(index);
    if (this.autoAttempt) this.startAutoWatchdog();
    this.emit();
  }

  toggle(): void {
    if (this.state.status === 'playing') {
      this.pause();
    } else if (this.state.status === 'paused') {
      this.resume();
    } else {
      void this.play(0);
    }
  }

  pause(): void {
    this.engine?.pause();
  }

  resume(): void {
    if (this.state.status !== 'paused') return;
    this.engine?.resume();
  }

  stop(): void {
    this.playSeq += 1;
    this.clearAutoWatchdog();
    this.autoAttempt = false;
    this.pendingContinuation = null;
    this.state.continueBlocked = false;
    this.engine?.stop();
    this.emit();
  }

  nextBlock(): void {
    this.stepBlock(1);
  }

  previousBlock(): void {
    this.stepBlock(-1);
  }

  private stepBlock(direction: -1 | 1): void {
    if (this.state.engine === 'moss') {
      if (this.state.status === 'idle') return;
      const blocks = this.ensureBlocks();
      const current = this.state.activeBlockIndex ?? 0;
      const target = Math.min(Math.max(current + direction, 0), blocks.length - 1);
      if (target === current && direction === 1) return;
      void this.play(target);
      return;
    }
    if (direction === 1) this.engine?.nextBlock();
    else this.engine?.previousBlock();
  }

  continueReading(): void {
    this.state.continueBlocked = false;
    void this.play(0);
  }

  setEngine(kind: SpeechEngineKind): void {
    this.switchEngine(kind, true);
  }

  private switchEngine(kind: SpeechEngineKind, persist: boolean): void {
    if (kind === this.state.engine) return;
    const wasPlaying = this.state.status === 'playing';
    const block = this.state.activeBlockIndex ?? 0;
    this.playSeq += 1;
    this.clearAutoWatchdog();
    this.autoAttempt = false;
    this.pendingContinuation = null;
    this.disposeEngine();
    this.state.engine = kind;
    this.state.status = 'idle';
    this.state.activeBlockIndex = null;
    this.state.activeBlockEndIndex = null;
    this.state.buffering = false;
    this.state.error = null;
    this.highlighter.clear();
    this.options.onBlockChange?.(null);
    if (persist) saveEngine(this.local, kind);
    if (kind === 'moss') void this.fetchMossConfig();
    this.emit();
    if (wasPlaying) void this.play(block);
  }

  /**
   * Re-reads persisted speech preferences into the live controller without
   * writing defaults back to storage (used after "Clear app data").
   */
  reloadSettings(): void {
    const settings = loadSpeechSettings(this.local);
    const mossKey = loadMossKey(this.local, this.session);

    this.state.autoNext = settings.autoNext;
    this.state.rate = settings.rate;
    this.engine?.setRate(settings.rate);
    this.state.browserVoiceUri = settings.voiceUri;
    if (this.engine && this.engineKind === 'browser') {
      this.engine.setVoice(pickVoice(this.state.browserVoices, this.state.browserVoiceUri));
    }

    const prevModel = this.state.mossModel;
    const prevVoice = this.state.mossVoiceId;
    this.switchEngine(settings.engine, false);
    this.applyMossKey(mossKey, hasRememberedMossKey(this.local), false);
    this.state.mossModel = loadMossModel(this.local);
    this.state.mossVoiceId = loadMossVoice(this.local);
    this.pageAutoVoice = this.resolveAutoVoiceForPage();
    if (this.state.engine === 'moss' && this.engine) {
      if (prevModel !== this.state.mossModel) {
        this.rebuildMossEngineIfNeeded();
      } else if (prevVoice !== this.state.mossVoiceId) {
        const voice = this.resolveMossVoice();
        this.engine.setVoice(voice ? mossVoiceToSpeechVoice(voice) : null);
      }
    }
    this.emit();
  }

  setBrowserVoice(uri: string | null): void {
    this.state.browserVoiceUri = uri && uri.trim().length > 0 ? uri : null;
    saveVoice(this.local, this.state.browserVoiceUri);
    if (this.engine && this.engineKind === 'browser') {
      this.engine.setVoice(pickVoice(this.state.browserVoices, this.state.browserVoiceUri));
    }
    this.emit();
  }

  setRate(rate: number): void {
    const next = clampSpeechRate(rate);
    this.state.rate = next;
    saveRate(this.local, next);
    this.engine?.setRate(next);
    this.emit();
  }

  setAutoNext(enabled: boolean): void {
    this.state.autoNext = enabled;
    saveAutoNext(this.local, enabled);
    this.emit();
  }

  setMossKey(key: string | null, remember: boolean): void {
    this.applyMossKey(key, remember, true);
  }

  private applyMossKey(key: string | null, remember: boolean, persist: boolean): void {
    const trimmed = key && key.trim().length > 0 ? key.trim() : null;
    if (persist) saveMossKey(this.local, this.session, trimmed, remember);
    this.invalidateMossVoices();
    this.playSeq += 1;
    this.state.mossKeyPresent = trimmed !== null;
    this.state.mossRemember = remember && trimmed !== null;
    this.state.mossVoices = [];
    this.state.mossVoicesError = null;
    this.state.mossVoicesHasMore = false;
    this.mossNextCursor = null;
    this.latchedMossVoiceId = null;
    this.pageAutoVoice = null;
    this.mossConfigLoaded = false;
    this.getClient().setApiKey(trimmed);
    this.rebuildMossEngineIfNeeded();
    this.emit();
  }

  forgetMossKey(): void {
    clearMossKey(this.local, this.session);
    this.setMossKey(null, false);
  }

  setMossModel(model: MossModelKey): void {
    this.state.mossModel = model;
    saveMossModel(this.local, model);
    this.rebuildMossEngineIfNeeded();
    this.emit();
  }

  setMossVoice(voiceId: string | null): void {
    const next = voiceId && voiceId.trim().length > 0 ? voiceId.trim() : null;
    this.state.mossVoiceId = next;
    this.pageAutoVoice = next ? null : this.resolveAutoVoiceForPage();
    saveMossVoice(this.local, next);
    if (this.engine && this.engineKind === 'moss') {
      const voice = this.resolveMossVoice();
      this.engine.setVoice(voice ? mossVoiceToSpeechVoice(voice) : null);
    }
    this.emit();
  }

  private rebuildMossEngineIfNeeded(): void {
    if (this.state.engine !== 'moss' || !this.engine) return;
    const wasPlaying = this.state.status === 'playing';
    const block = this.state.activeBlockIndex ?? 0;
    this.playSeq += 1;
    this.disposeEngine();
    this.state.status = 'idle';
    this.state.activeBlockIndex = null;
    this.state.activeBlockEndIndex = null;
    this.state.buffering = false;
    this.highlighter.clear();
    this.options.onBlockChange?.(null);
    if (wasPlaying) void this.play(block);
  }

  setMossVoiceFilter(filter: MossVoiceFilter): void {
    this.state.mossFilter = { ...filter };
    this.emit();
    void this.loadMossVoices(true);
  }

  private invalidateMossVoices(): void {
    this.mossVoicesRequest += 1;
    this.mossVoicesAbort?.abort();
    this.mossVoicesAbort = null;
    this.state.mossVoicesLoading = false;
  }

  async loadMossVoices(reset = true): Promise<void> {
    const request = ++this.mossVoicesRequest;
    this.mossVoicesAbort?.abort();
    const abort = new AbortController();
    this.mossVoicesAbort = abort;
    this.state.mossVoicesLoading = true;
    this.state.mossVoicesError = null;
    this.emit();
    try {
      const ready = await this.ensureMossReady();
      if (request !== this.mossVoicesRequest || abort.signal.aborted) return;
      if (!ready) return;
      const query = toMossVoiceQuery(this.state.mossFilter, reset ? null : this.mossNextCursor);
      const list = await this.getClient().listVoices(query, abort.signal);
      if (request !== this.mossVoicesRequest || abort.signal.aborted) return;
      this.state.mossVoices = reset ? list.voices : [...this.state.mossVoices, ...list.voices];
      this.state.mossVoicesHasMore = list.hasMore;
      this.mossNextCursor = list.nextCursor;
      if (!this.latchedMossVoiceId && this.state.mossVoices.length > 0) {
        this.latchedMossVoiceId = this.state.mossVoices[0].id;
      }
    } catch (error) {
      if (request !== this.mossVoicesRequest || abort.signal.aborted) return;
      this.state.mossVoicesError =
        error instanceof MossTtsError
          ? describeSpeechError(error.code)
          : 'Could not load MOSS voices.';
    } finally {
      if (request === this.mossVoicesRequest) {
        this.state.mossVoicesLoading = false;
        this.mossVoicesAbort = null;
        this.emit();
      }
    }
  }

  loadMoreMossVoices(): Promise<void> {
    if (this.state.mossVoicesLoading) return Promise.resolve();
    return this.loadMossVoices(false);
  }

  async clearMossCache(): Promise<boolean> {
    return this.getCache().clear();
  }

  dismissError(): void {
    this.state.error = null;
    this.emit();
  }

  private handleStatus = (status: SpeechStatus): void => {
    this.state.status = status;
    if (status === 'idle') {
      this.highlighter.clear();
      this.state.activeBlockIndex = null;
      this.state.activeBlockEndIndex = null;
      this.options.onBlockChange?.(null);
    }
    this.emit();
  };

  private handleSegment = (segment: SpeechSegment | null): void => {
    if (!segment) {
      this.state.activeBlockIndex = null;
      this.state.activeBlockEndIndex = null;
      this.highlighter.clear();
      this.options.onBlockChange?.(null);
      this.emit();
      return;
    }
    this.state.activeBlockIndex = segment.blockIndex;
    this.state.activeBlockEndIndex = segment.blockEndIndex ?? segment.blockIndex;
    const block = this.blockSpanFor(segment);
    if (block) this.highlighter.show(block);
    this.options.onBlockChange?.(block);
    this.emit();
  };

  /**
   * The spoken block, or a block spanning every paragraph packed into the same
   * utterance, so the highlight covers everything being read.
   */
  private blockSpanFor(segment: SpeechSegment): SpeechBlock | null {
    const blocks = this.blocks;
    const first = blocks?.[segment.blockIndex];
    if (!blocks || !first) return null;
    const endIndex = segment.blockEndIndex ?? segment.blockIndex;
    if (endIndex <= segment.blockIndex) return first;
    const ranges: SpeechTextRange[] = [];
    for (let i = segment.blockIndex; i <= endIndex; i += 1) {
      const block = blocks[i];
      if (block) ranges.push(...block.ranges);
    }
    return { ...first, ranges };
  }

  private handleQueueEnd = (): void => {
    this.clearAutoWatchdog();
    if (this.state.autoNext && this.pageNext) {
      const { href, slug } = this.pageNext;
      // In-document navigation: remember which page should start playing and
      // let the router swap the page; the page then calls `setPage`.
      this.pendingContinuation = slug;
      this.options.onNavigate?.(href);
    }
    this.emit();
  };

  private handleError = (error: SpeechError): void => {
    if (this.autoAttempt) {
      this.autoAttempt = false;
      this.clearAutoWatchdog();
      this.state.continueBlocked = true;
      this.emit();
      return;
    }
    this.setError(error);
  };

  private handleBuffering = (buffering: boolean): void => {
    this.state.buffering = buffering;
    this.emit();
  };

  private handleStarted = (): void => {
    this.started = true;
    if (this.autoAttempt) {
      this.autoAttempt = false;
      this.clearAutoWatchdog();
    }
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playSeq += 1;
    this.invalidateMossVoices();
    this.clearAutoWatchdog();
    this.disposeEngine();
    this.highlighter.dispose();
    this.unsubscribeVoices?.();
    this.unsubscribeVoices = null;
  }
}

export function createSpeechController(options: SpeechControllerOptions): SpeechController {
  return new SpeechController(options);
}

export const DEFAULT_RATE = DEFAULT_SPEECH_RATE;

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import { APP_DATA_CLEARED_EVENT, APP_DATA_UPDATED_EVENT } from '../lib/appData.ts';
import { withBase } from '../lib/paths.ts';
import {
  createSpeechController,
  extractFromDom,
  type SpeechController,
  type SpeechControllerState,
} from '../lib/tts/controller.ts';
import { withLeadingTitle, type SpeechBlock } from '../lib/tts/extract.ts';
import { createDomHighlighter } from '../lib/tts/highlight.ts';
import { scrollBlockIntoView } from '../lib/tts/scroll.ts';
import type { MossModelKey } from '../lib/tts/moss/settings.ts';
import type { MossVoiceFilter } from '../lib/tts/moss/voiceFilters.ts';
import type { SpeechEngineKind } from '../lib/tts/types.ts';

export interface SpeechPage {
  slug: string;
  /** Page title, read together with the first block instead of as its own audio. */
  title?: string;
  next: { href: string; slug: string } | null;
  getRoots: () => Element[];
}

interface SpeechActions {
  play: (index?: number) => void;
  toggle: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  nextBlock: () => void;
  previousBlock: () => void;
  continueReading: () => void;
  dismissError: () => void;
  setEngine: (kind: SpeechEngineKind) => void;
  setBrowserVoice: (uri: string | null) => void;
  setRate: (rate: number) => void;
  setAutoNext: (enabled: boolean) => void;
  setMossKey: (key: string | null, remember: boolean) => void;
  forgetMossKey: () => void;
  setMossModel: (model: MossModelKey) => void;
  setMossVoice: (voiceId: string | null) => void;
  setMossVoiceFilter: (filter: MossVoiceFilter) => void;
  loadMossVoices: (reset?: boolean) => Promise<void>;
  loadMoreMossVoices: () => Promise<void>;
  clearMossCache: () => Promise<boolean>;
  reloadSettings: () => void;
}

interface SpeechContextValue extends SpeechActions {
  state: SpeechControllerState | null;
  blocks: SpeechBlock[];
  setPage: (page: SpeechPage) => void;
  clearPage: (slug: string) => void;
}

const BASE = import.meta.env.BASE_URL;
const BASE_PREFIX = BASE.endsWith('/') ? BASE.slice(0, -1) : BASE;

function isReadablePath(pathname: string): boolean {
  const relative =
    BASE_PREFIX && pathname.startsWith(`${BASE_PREFIX}/`)
      ? pathname.slice(BASE_PREFIX.length)
      : pathname;
  const parts = relative.split('/').filter(Boolean);
  return parts.length === 2 && (parts[0] === 'pages' || parts[0] === 'resources');
}

const SpeechContext = createContext<SpeechContextValue | null>(null);

function safeStorage(kind: 'local' | 'session'): Storage | null {
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function SpeechProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const navigateRef = useRef(navigate);

  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  const [controller, setController] = useState<SpeechController | null>(null);
  const [state, setState] = useState<SpeechControllerState | null>(null);
  const [blocks, setBlocks] = useState<SpeechBlock[]>([]);
  const pendingPageRef = useRef<SpeechPage | null>(null);

  const applyPage = useCallback((instance: SpeechController, page: SpeechPage) => {
    let extracted: SpeechBlock[] = [];
    try {
      extracted = withLeadingTitle(extractFromDom(page.getRoots()), page.title);
    } catch {
      extracted = [];
    }
    setBlocks(extracted);
    instance.setPage({
      slug: page.slug,
      next: page.next,
      extract: () => extracted,
    });
  }, []);

  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    const proxyBase = import.meta.env.PUBLIC_MOSS_PROXY_BASE || withBase('api/moss', base);
    const instance = createSpeechController({
      slug: '',
      next: null,
      extract: () => [],
      storage: { local: safeStorage('local'), session: safeStorage('session') },
      proxyBase,
      highlighter: createDomHighlighter(document),
      onState: (next) => setState({ ...next }),
      onBlockChange: (block) => {
        if (block) scrollBlockIntoView(block);
      },
      onNavigate: (href) => {
        void Promise.resolve(navigateRef.current(href)).catch(() => {
          window.location.href = href;
        });
      },
    });
    setController(instance);
    setState({ ...instance.getState() });
    if (pendingPageRef.current) applyPage(instance, pendingPageRef.current);
    return () => {
      instance.dispose();
      setController(null);
    };
  }, [applyPage]);

  useEffect(() => {
    if (controller && !isReadablePath(location.pathname)) {
      controller.stop();
    }
  }, [controller, location.pathname]);

  useEffect(() => {
    if (!controller) return;
    const onDataCleared = (event: Event) => {
      const categories = (event as CustomEvent<readonly string[]>).detail;
      if (categories?.includes('speech')) {
        // Audio cache deletion already ran (and was awaited) before this event.
        controller.reloadSettings();
      }
    };
    const onDataUpdated = (event: Event) => {
      const categories = (event as CustomEvent<readonly string[]>).detail;
      if (categories?.includes('speech')) controller.reloadSettings();
    };
    window.addEventListener(APP_DATA_CLEARED_EVENT, onDataCleared);
    window.addEventListener(APP_DATA_UPDATED_EVENT, onDataUpdated);
    return () => {
      window.removeEventListener(APP_DATA_CLEARED_EVENT, onDataCleared);
      window.removeEventListener(APP_DATA_UPDATED_EVENT, onDataUpdated);
    };
  }, [controller]);

  const setPage = useCallback(
    (page: SpeechPage) => {
      // A page can register before the provider's creation effect has run
      // (child effects run before parent effects); keep it for that moment.
      pendingPageRef.current = page;
      if (controller) applyPage(controller, page);
    },
    [controller, applyPage]
  );

  const clearPage = useCallback(
    (slug: string) => {
      pendingPageRef.current = null;
      controller?.clearPage(slug);
    },
    [controller]
  );

  const actions = useMemo<SpeechActions>(
    () => ({
      play: (index = 0) => {
        void controller?.play(index);
      },
      toggle: () => controller?.toggle(),
      pause: () => controller?.pause(),
      resume: () => controller?.resume(),
      stop: () => controller?.stop(),
      nextBlock: () => controller?.nextBlock(),
      previousBlock: () => controller?.previousBlock(),
      continueReading: () => controller?.continueReading(),
      dismissError: () => controller?.dismissError(),
      setEngine: (kind) => controller?.setEngine(kind),
      setBrowserVoice: (uri) => controller?.setBrowserVoice(uri),
      setRate: (rate) => controller?.setRate(rate),
      setAutoNext: (enabled) => controller?.setAutoNext(enabled),
      setMossKey: (key, remember) => controller?.setMossKey(key, remember),
      forgetMossKey: () => controller?.forgetMossKey(),
      setMossModel: (model) => controller?.setMossModel(model),
      setMossVoice: (voiceId) => controller?.setMossVoice(voiceId),
      setMossVoiceFilter: (filter) => controller?.setMossVoiceFilter(filter),
      loadMossVoices: (reset = true) =>
        controller ? controller.loadMossVoices(reset) : Promise.resolve(),
      loadMoreMossVoices: () => (controller ? controller.loadMoreMossVoices() : Promise.resolve()),
      clearMossCache: () => (controller ? controller.clearMossCache() : Promise.resolve(false)),
      reloadSettings: () => controller?.reloadSettings(),
    }),
    [controller]
  );

  const value = useMemo<SpeechContextValue>(
    () => ({ state, blocks, setPage, clearPage, ...actions }),
    [state, blocks, setPage, clearPage, actions]
  );

  return <SpeechContext.Provider value={value}>{children}</SpeechContext.Provider>;
}

export function useSpeech(): SpeechContextValue {
  const value = useContext(SpeechContext);
  if (!value) throw new Error('useSpeech must be used inside SpeechProvider');
  return value;
}

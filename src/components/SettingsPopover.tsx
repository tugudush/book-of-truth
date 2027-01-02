import { useEffect, useRef, useState, type RefObject } from 'react';
import { describeVoice } from '../lib/tts/voices.ts';
import { describeMossVoice } from '../lib/tts/moss/voices.ts';
import {
  MOSS_API_KEYS_URL,
  MOSS_AUTO_VOICE_NAMES,
  MOSS_USAGE_URL,
} from '../lib/tts/moss/settings.ts';
import {
  DEFAULT_MOSS_VOICE_FILTER,
  MOSS_VOICE_ACCENTS,
  MOSS_VOICE_GENDERS,
  MOSS_VOICE_SCENES,
  type MossVoiceFilter,
} from '../lib/tts/moss/voiceFilters.ts';
import type { MossModelKey } from '../lib/tts/moss/settings.ts';
import { useSpeech } from '../providers/SpeechProvider.tsx';

interface SettingsPopoverProps {
  open: boolean;
  popoverRef: RefObject<HTMLDivElement | null>;
  engineSelectRef: RefObject<HTMLSelectElement | null>;
  keyInputRef: RefObject<HTMLInputElement | null>;
  mossVoiceSelectRef: RefObject<HTMLSelectElement | null>;
}

export function SettingsPopover({
  open,
  popoverRef,
  engineSelectRef,
  keyInputRef,
  mossVoiceSelectRef,
}: SettingsPopoverProps) {
  const {
    state,
    setEngine,
    setBrowserVoice,
    setRate,
    setAutoNext,
    setMossKey,
    forgetMossKey,
    setMossModel,
    setMossVoice,
    setMossVoiceFilter,
    loadMossVoices,
    loadMoreMossVoices,
    clearMossCache,
  } = useSpeech();

  const [keyword, setKeyword] = useState(state?.mossFilter.keyword ?? '');
  const [remember, setRemember] = useState(state?.mossRemember ?? false);
  const [keyValue, setKeyValue] = useState('');
  const [cacheStatus, setCacheStatus] = useState<string | null>(null);
  const stateRef = useRef(state);
  const keywordTimer = useRef<number | null>(null);
  const filterKeyword = state?.mossFilter.keyword;
  const mossRemember = state?.mossRemember;

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (filterKeyword !== undefined) setKeyword(filterKeyword);
  }, [filterKeyword]);

  useEffect(() => {
    if (mossRemember !== undefined) setRemember(mossRemember);
  }, [mossRemember]);

  useEffect(
    () => () => {
      if (keywordTimer.current !== null) window.clearTimeout(keywordTimer.current);
    },
    []
  );

  if (!state) return null;

  const currentFilter: MossVoiceFilter = state.mossFilter ?? DEFAULT_MOSS_VOICE_FILTER;
  const voicesStatus = state.mossVoicesLoading
    ? 'Loading voices…'
    : state.mossVoicesError
      ? state.mossVoicesError
      : '';

  const applyFilter = (patch: Partial<MossVoiceFilter>) => {
    if (keywordTimer.current !== null) {
      window.clearTimeout(keywordTimer.current);
      keywordTimer.current = null;
    }
    setMossVoiceFilter({ ...currentFilter, keyword, ...patch });
  };

  const onKeywordChange = (value: string) => {
    setKeyword(value);
    if (keywordTimer.current !== null) window.clearTimeout(keywordTimer.current);
    keywordTimer.current = window.setTimeout(() => {
      keywordTimer.current = null;
      setMossVoiceFilter({ ...stateRef.current!.mossFilter, keyword: value });
    }, 350);
  };

  const onSaveKey = () => {
    setMossKey(keyValue, remember);
    setKeyValue('');
  };

  const onForgetKey = () => {
    forgetMossKey();
    setKeyValue('');
  };

  const onClearCache = async () => {
    const ok = await clearMossCache();
    setCacheStatus(
      ok
        ? 'MOSS audio cache cleared.'
        : 'Could not clear the MOSS audio cache. Cached audio may remain in this browser.'
    );
  };

  return (
    <div className="listen-popover" id="listen-popover" ref={popoverRef} hidden={!open}>
      <div className="listen-field">
        <label htmlFor="listen-engine">Voice engine</label>
        <select
          id="listen-engine"
          ref={engineSelectRef}
          value={state.engine}
          onChange={(event) => setEngine(event.target.value === 'moss' ? 'moss' : 'browser')}
        >
          <option value="browser">Browser (built-in)</option>
          <option value="moss">MOSS AI (natural)</option>
        </select>
      </div>

      <div hidden={state.engine !== 'browser'}>
        <div className="listen-field">
          <label htmlFor="listen-voice">Voice</label>
          <select
            id="listen-voice"
            value={state.browserVoiceUri ?? ''}
            onChange={(event) => setBrowserVoice(event.target.value || null)}
          >
            <option value="">Automatic (recommended)</option>
            {state.browserVoices.map((voice) => (
              <option key={voice.voiceURI} value={voice.voiceURI}>
                {describeVoice(voice)}
              </option>
            ))}
          </select>
        </div>
        <p className="listen-note">
          Voices come from your browser and operating system. Some voices need an internet
          connection.
        </p>
      </div>

      <div hidden={state.engine !== 'moss'}>
        <div className="listen-field" hidden={state.mossServerKey}>
          <label htmlFor="listen-moss-key">MOSS API key</label>
          <input
            id="listen-moss-key"
            ref={keyInputRef}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={keyValue}
            onChange={(event) => setKeyValue(event.target.value)}
          />
          <label className="listen-check">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />
            <span>Remember on this device</span>
          </label>
          <div className="listen-actions">
            <button type="button" className="btn-subtle" onClick={onSaveKey}>
              Save key
            </button>
            <button
              type="button"
              className="btn-subtle"
              hidden={!state.mossKeyPresent}
              onClick={onForgetKey}
            >
              Forget key
            </button>
          </div>
          <p className="listen-note">
            <a href={MOSS_API_KEYS_URL} target="_blank" rel="noopener noreferrer">
              Get a MOSS API key
            </a>
          </p>
        </div>
        <p className="listen-note" hidden={!state.mossServerKey}>
          MOSS AI is provided by this site.
        </p>

        <div className="listen-field">
          <label htmlFor="listen-moss-model">MOSS model</label>
          <select
            id="listen-moss-model"
            value={state.mossModel}
            onChange={(event) =>
              setMossModel((event.target.value === 'flash' ? 'flash' : 'pro') as MossModelKey)
            }
          >
            <option value="pro">Pro — most natural</option>
            <option value="flash">Flash — faster</option>
          </select>
        </div>

        <div className="listen-field">
          <label htmlFor="listen-moss-voice">MOSS voice</label>
          <select
            id="listen-moss-voice"
            ref={mossVoiceSelectRef}
            value={state.mossVoiceId ?? ''}
            onChange={(event) => setMossVoice(event.target.value || null)}
          >
            <option value="">Automatic (recommended)</option>
            {state.mossVoices.map((voice) => (
              <option key={voice.id} value={voice.id}>
                {describeMossVoice(voice)}
              </option>
            ))}
          </select>
          <div className="listen-actions">
            <button
              type="button"
              className="btn-subtle"
              disabled={state.mossVoicesLoading}
              onClick={() => void loadMossVoices(true)}
            >
              Load voices
            </button>
            <button
              type="button"
              className="btn-subtle"
              hidden={!state.mossVoicesHasMore}
              onClick={() => void loadMoreMossVoices()}
            >
              Load more voices
            </button>
          </div>
          <p className="listen-note" hidden={state.mossVoiceId !== null}>
            Automatic uses {MOSS_AUTO_VOICE_NAMES.mary} for messages from Mary and{' '}
            {MOSS_AUTO_VOICE_NAMES.jesus} for everything else. Pick a specific voice above to use it
            for every message.
          </p>
          <p className="listen-note" hidden={voicesStatus.length === 0}>
            {voicesStatus}
          </p>
        </div>

        <div className="listen-field">
          <label htmlFor="listen-moss-filter-keyword">Find a voice</label>
          <input
            id="listen-moss-filter-keyword"
            type="search"
            placeholder="Name, keyword, or voice ID"
            value={keyword}
            onChange={(event) => onKeywordChange(event.target.value)}
          />
        </div>
        <div className="listen-field-row">
          <div className="listen-field">
            <label htmlFor="listen-moss-filter-scene">Scene</label>
            <select
              id="listen-moss-filter-scene"
              value={currentFilter.scene ?? ''}
              onChange={(event) => applyFilter({ scene: event.target.value || null })}
            >
              <option value="">Any</option>
              {MOSS_VOICE_SCENES.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="listen-field">
            <label htmlFor="listen-moss-filter-gender">Gender</label>
            <select
              id="listen-moss-filter-gender"
              value={currentFilter.gender ?? ''}
              onChange={(event) => applyFilter({ gender: event.target.value || null })}
            >
              <option value="">Any</option>
              {MOSS_VOICE_GENDERS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="listen-field">
            <label htmlFor="listen-moss-filter-accent">Accent</label>
            <select
              id="listen-moss-filter-accent"
              value={currentFilter.accent ?? ''}
              onChange={(event) => applyFilter({ accent: event.target.value || null })}
            >
              <option value="">Any</option>
              {MOSS_VOICE_ACCENTS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="listen-note">
          MOSS bills CNY 0.20 per 10K characters (4 credits per 10K). When a message starts playing,
          the rest of its audio is generated ahead of time and cached in this browser.
        </p>
        <p className="listen-note">
          When MOSS AI is selected, the text being read and your API key are sent to MOSS
          (api.moss.cn) through this app's proxy. Nothing is stored on the server.
        </p>
        <div className="listen-actions">
          <button type="button" className="btn-subtle" onClick={() => void onClearCache()}>
            Clear MOSS audio cache
          </button>
          <span className="listen-note" hidden={!cacheStatus}>
            {cacheStatus}
          </span>
        </div>
      </div>

      <div className="listen-field">
        <label htmlFor="listen-rate">
          Speed <span className="listen-rate-value">{state.rate.toFixed(1)}×</span>
        </label>
        <input
          id="listen-rate"
          type="range"
          min="0.5"
          max="2"
          step="0.1"
          value={state.rate}
          aria-valuetext={`${state.rate} times`}
          onChange={(event) => setRate(Number(event.target.value))}
        />
      </div>

      <label className="listen-check">
        <input
          type="checkbox"
          checked={state.autoNext}
          onChange={(event) => setAutoNext(event.target.checked)}
        />
        <span>Continue to the next message</span>
      </label>
    </div>
  );
}

export { MOSS_USAGE_URL };

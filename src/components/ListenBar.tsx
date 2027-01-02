import { useEffect, useRef, useState } from 'react';
import { MOSS_USAGE_URL } from '../lib/tts/moss/settings.ts';
import { useSpeech } from '../providers/SpeechProvider.tsx';
import { SettingsPopover } from './SettingsPopover.tsx';

type FocusTarget = 'engine' | 'key' | 'moss-voice';

interface ListenBarProps {
  targetLabel?: string;
}

export function ListenBar({ targetLabel = 'this message' }: ListenBarProps) {
  const speech = useSpeech();
  const { state, blocks, toggle, previousBlock, nextBlock, stop, continueReading, dismissError } =
    speech;

  const [popoverOpen, setPopoverOpen] = useState(false);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const engineSelectRef = useRef<HTMLSelectElement>(null);
  const keyInputRef = useRef<HTMLInputElement>(null);
  const mossVoiceSelectRef = useRef<HTMLSelectElement>(null);
  const initialFocusRef = useRef<FocusTarget>('engine');
  const didFocusRef = useRef(false);

  useEffect(() => {
    if (!popoverOpen) {
      didFocusRef.current = false;
      return;
    }
    if (didFocusRef.current) return;
    didFocusRef.current = true;
    const target = initialFocusRef.current;
    if (target === 'key') keyInputRef.current?.focus();
    else if (target === 'moss-voice') mossVoiceSelectRef.current?.focus();
    else engineSelectRef.current?.focus();
    const popover = popoverRef.current;
    if (popover && window.matchMedia('(max-width: 768px), (max-height: 480px)').matches) {
      const maxHeight = Number.parseFloat(window.getComputedStyle(popover).maxHeight);
      if (popover.getBoundingClientRect().top + maxHeight > window.innerHeight) {
        popover.closest('.listen-bar')?.scrollIntoView({ block: 'start' });
      }
    }
    initialFocusRef.current = 'engine';
  }, [popoverOpen]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPopoverOpen(false);
        settingsBtnRef.current?.focus();
      }
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target)) return;
      if (settingsBtnRef.current?.contains(target)) return;
      setPopoverOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, [popoverOpen]);

  if (!state) {
    return <section className="listen-bar" hidden />;
  }

  const statusLabel =
    state.status === 'playing' ? 'Pause' : state.status === 'paused' ? 'Resume' : 'Listen';
  const ariaLabel =
    state.status === 'playing'
      ? 'Pause reading'
      : state.status === 'paused'
        ? 'Resume reading'
        : `Listen to ${targetLabel}`;
  const blockCount = state.blockCount || blocks.length;
  const activeIndex = state.activeBlockIndex ?? 0;
  const activeEndIndex = state.activeBlockEndIndex ?? activeIndex;
  const error = state.error;

  const openSettings = () => {
    initialFocusRef.current = 'engine';
    setPopoverOpen(true);
  };

  const onAlertAction = () => {
    if (!error?.action) return;
    if (error.action === 'use-browser-voice') {
      const block = state.activeBlockIndex ?? 0;
      speech.setEngine('browser');
      speech.play(block);
    } else if (error.action === 'open-settings') {
      dismissError();
      initialFocusRef.current =
        state.engine === 'moss' && !state.mossServerKey ? 'key' : 'moss-voice';
      setPopoverOpen(true);
    }
  };

  return (
    <section className="listen-bar" hidden={!state.supported}>
      <div className="listen-row">
        <button
          type="button"
          className="listen-main"
          data-listen-toggle
          data-state={state.status}
          aria-label={ariaLabel}
          onClick={toggle}
        >
          <svg
            className="listen-icon listen-icon-play"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M8 5v14l11-7z" />
          </svg>
          <svg
            className="listen-icon listen-icon-pause"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
          </svg>
          <span data-listen-label>{statusLabel}</span>
        </button>

        <span className="listen-buffering" role="status" hidden={!state.buffering}>
          <span className="listen-spinner" aria-hidden="true" />
          <span className="visually-hidden">Loading audio…</span>
        </span>

        <div className="listen-controls" hidden={state.status === 'idle'}>
          <button
            type="button"
            className="listen-icon-btn"
            aria-label="Previous paragraph"
            onClick={previousBlock}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M6 6h2v12H6zM9.5 12l8.5 6V6z" />
            </svg>
          </button>
          <span className="listen-status">
            {activeEndIndex > activeIndex
              ? `Paragraphs ${Math.min(activeIndex + 1, Math.max(blockCount, 1))}–${Math.min(activeEndIndex + 1, Math.max(blockCount, 1))} of ${blockCount}`
              : `Paragraph ${Math.min(activeIndex + 1, Math.max(blockCount, 1))} of ${blockCount}`}
          </span>
          <button
            type="button"
            className="listen-icon-btn"
            aria-label="Next paragraph"
            onClick={nextBlock}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z" />
            </svg>
          </button>
          <button
            type="button"
            className="listen-icon-btn"
            aria-label="Stop reading"
            onClick={stop}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M6 6h12v12H6z" />
            </svg>
          </button>
        </div>

        <span className="listen-meta">
          {state.status === 'idle' ? `${blockCount} paragraphs` : ''}
        </span>

        <button
          type="button"
          ref={settingsBtnRef}
          className="listen-icon-btn listen-settings-btn"
          aria-label="Voice and speed"
          aria-expanded={popoverOpen}
          aria-controls="listen-popover"
          onClick={() => {
            if (popoverOpen) {
              setPopoverOpen(false);
            } else {
              openSettings();
            }
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M19.4 13a7.6 7.6 0 0 0 .05-1 7.6 7.6 0 0 0-.05-1l2.1-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.6-.22l-2.5 1a7.3 7.3 0 0 0-1.72-1l-.38-2.65a.5.5 0 0 0-.5-.42h-4a.5.5 0 0 0-.5.42l-.38 2.65a7.3 7.3 0 0 0-1.72 1l-2.5-1a.5.5 0 0 0-.6.22l-2 3.46a.5.5 0 0 0 .12.64L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.65a.5.5 0 0 0-.12.64l2 3.46a.5.5 0 0 0 .6.22l2.5-1a7.3 7.3 0 0 0 1.72 1l.38 2.65a.5.5 0 0 0 .5.42h4a.5.5 0 0 0 .5-.42l.38-2.65a7.3 7.3 0 0 0 1.72-1l2.5 1a.5.5 0 0 0 .6-.22l2-3.46a.5.5 0 0 0-.12-.64zM12 15.5A3.5 3.5 0 1 1 15.5 12 3.5 3.5 0 0 1 12 15.5z" />
          </svg>
        </button>
      </div>

      <div className="listen-alert" role="alert" hidden={!error}>
        {error && (
          <>
            <span>{error.message}</span>
            {error.action && (
              <button type="button" className="btn-subtle" onClick={onAlertAction}>
                {error.action === 'open-settings' ? 'Open voice settings' : 'Use browser voice'}
              </button>
            )}
            {error.code === 'moss-credits' && (
              <a href={MOSS_USAGE_URL} target="_blank" rel="noopener noreferrer">
                MOSS usage
              </a>
            )}
            <button type="button" className="btn-subtle" onClick={dismissError}>
              Dismiss
            </button>
          </>
        )}
      </div>

      <button
        type="button"
        className="listen-continue"
        hidden={!state.continueBlocked}
        onClick={continueReading}
      >
        Continue reading
      </button>

      <SettingsPopover
        open={popoverOpen}
        popoverRef={popoverRef}
        engineSelectRef={engineSelectRef}
        keyInputRef={keyInputRef}
        mossVoiceSelectRef={mossVoiceSelectRef}
      />
    </section>
  );
}

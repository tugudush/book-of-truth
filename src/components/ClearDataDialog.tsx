import { useEffect, useRef, useState } from 'react';
import {
  DATA_CATEGORIES,
  clearAppData,
  getAppDataSummary,
  notifyAppDataCleared,
  type AppDataSummary,
  type DataCategory,
} from '../lib/appData.ts';

interface CategoryMeta {
  label: string;
  description: string;
  status: (summary: AppDataSummary) => string;
}

const CATEGORY_META: Record<DataCategory, CategoryMeta> = {
  bookmarks: {
    label: 'Bookmarks',
    description:
      'Messages and resources you have bookmarked, including notes attached to bookmarks.',
    status: (s) => (s.bookmarks > 0 ? `${s.bookmarks} saved` : 'None'),
  },
  personalNotes: {
    label: 'Personal notes',
    description: 'Reflections you wrote on message and resource pages (shown on My notes).',
    status: (s) => (s.personalNotes > 0 ? `${s.personalNotes} saved` : 'None'),
  },
  lastReading: {
    label: 'Reading position',
    description:
      'The last message or resource you opened, used for “Continue reading” on the home page.',
    status: (s) => (s.hasLastReading ? 'Saved' : 'None'),
  },
  speech: {
    label: 'Read-aloud settings & cached audio',
    description:
      'Engine, voice, speed, auto-next, MOSS AI voice/model preferences, your MOSS API key (stored locally or for this session), and cached MOSS audio.',
    status: (s) => (s.hasSpeechSettings ? 'Customized' : 'Default'),
  },
  theme: {
    label: 'Appearance',
    description: 'Your saved light or dark theme choice.',
    status: (s) => (s.hasTheme ? 'Saved' : 'Default'),
  },
};

interface ClearDataDialogProps {
  onClose: () => void;
  onCleared?: (categories: readonly DataCategory[]) => void;
}

type Phase = 'select' | 'confirm' | 'done' | 'failed';

export function ClearDataDialog({ onClose, onCleared }: ClearDataDialogProps) {
  const [selected, setSelected] = useState<Set<DataCategory>>(() => new Set(DATA_CATEGORIES));
  const [summary, setSummary] = useState<AppDataSummary>(() => getAppDataSummary());
  const [phase, setPhase] = useState<Phase>('select');
  const [cleared, setCleared] = useState<readonly DataCategory[]>([]);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const toggle = (category: DataCategory) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const chosen = DATA_CATEGORIES.filter((category) => selected.has(category));
  const allSelected = chosen.length === DATA_CATEGORIES.length;
  const someSelected = chosen.length > 0 && !allSelected;

  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected;
  }, [someSelected]);

  const handleClear = () => {
    const result = clearAppData(chosen);
    notifyAppDataCleared(result.ok ? result.cleared : chosen);
    onCleared?.(chosen);
    if (!result.ok) {
      setPhase('failed');
      return;
    }
    setCleared(chosen);
    setPhase('done');
  };

  return (
    <div className="clear-dialog-portal">
      <button
        type="button"
        aria-label="Dismiss"
        tabIndex={-1}
        className="clear-dialog-backdrop"
        onClick={onClose}
      />
      <div role="dialog" aria-modal="true" aria-label="Clear app data" className="clear-dialog">
        <div className="clear-dialog-header">
          <h2>Clear app data</h2>
          <button
            type="button"
            ref={closeRef}
            className="btn-subtle"
            aria-label="Close"
            title="Close"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {phase === 'select' && (
          <>
            <div className="clear-dialog-body">
              <p className="clear-dialog-intro">
                Book of Truth keeps your data only in this browser — nothing is sent to a server.
                Choose what to remove from this device.
              </p>
              <div className="clear-select-all-row">
                <label className="clear-select-label">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(DATA_CATEGORIES))}
                    aria-label="Select all"
                  />
                  Select all
                </label>
              </div>
              <fieldset className="clear-category-list">
                <legend className="visually-hidden">Data categories</legend>
                {DATA_CATEGORIES.map((category) => {
                  const meta = CATEGORY_META[category];
                  const isChecked = selected.has(category);
                  return (
                    <label
                      key={category}
                      className={isChecked ? 'clear-category-item checked' : 'clear-category-item'}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggle(category)}
                        aria-label={meta.label}
                      />
                      <span className="clear-category-text">
                        <span className="clear-category-head">
                          <span className="clear-category-label">{meta.label}</span>
                          <span className="clear-category-status">{meta.status(summary)}</span>
                        </span>
                        <span className="clear-category-desc">{meta.description}</span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            </div>
            <div className="clear-dialog-footer">
              <button type="button" className="btn-subtle" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-subtle btn-danger"
                disabled={chosen.length === 0}
                onClick={() => {
                  setSummary(getAppDataSummary());
                  setPhase('confirm');
                }}
              >
                Clear selected data
              </button>
            </div>
          </>
        )}

        {phase === 'confirm' && (
          <>
            <div className="clear-dialog-body">
              <h3 className="clear-phase-title">Remove the selected data?</h3>
              <div className="clear-chip-row">
                {chosen.map((category) => (
                  <span key={category} className="clear-chip">
                    {CATEGORY_META[category].label}
                  </span>
                ))}
              </div>
              <p className="clear-warning">
                This permanently deletes the selected data from this browser. It cannot be undone.
              </p>
            </div>
            <div className="clear-dialog-footer">
              <button type="button" className="btn-subtle" onClick={() => setPhase('select')}>
                Back
              </button>
              <button type="button" className="btn-subtle btn-danger solid" onClick={handleClear}>
                Yes, clear data
              </button>
            </div>
          </>
        )}

        {phase === 'done' && (
          <>
            <div className="clear-dialog-body">
              <h3 className="clear-phase-title done">Data cleared</h3>
              <p className="clear-dialog-intro">
                Removed from this browser: {cleared.map((c) => CATEGORY_META[c].label).join(', ')}.
              </p>
            </div>
            <div className="clear-dialog-footer">
              <button type="button" className="btn-subtle" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        )}

        {phase === 'failed' && (
          <>
            <div className="clear-dialog-body">
              <h3 className="clear-phase-title">Data could not be cleared</h3>
              <p role="alert" className="clear-warning">
                This browser blocked local storage, so some selected data may still be stored. Allow
                site data for this page or leave private browsing, then try again.
              </p>
            </div>
            <div className="clear-dialog-footer">
              <button
                type="button"
                className="btn-subtle"
                onClick={() => {
                  setSummary(getAppDataSummary());
                  setPhase('select');
                }}
              >
                Back
              </button>
              <button type="button" className="btn-subtle btn-danger" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function ClearDataIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

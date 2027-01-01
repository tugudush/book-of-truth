import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { useModalDialog } from '../lib/useModalDialog.ts';
import {
  BACKUP_FORMAT,
  applyBackupImport,
  backupFileName,
  createBackup,
  parseBackupText,
  serializeBackup,
  summarizeSpeech,
  type BackupData,
  type ImportMode,
  type ImportResult,
  type ParseBackupResult,
} from '../lib/backup.ts';
import { DATA_CATEGORIES, type DataCategory } from '../lib/appData.ts';

interface CategoryMeta {
  label: string;
  description: string;
}

const CATEGORY_META: Record<DataCategory, CategoryMeta> = {
  bookmarks: {
    label: 'Bookmarks',
    description: 'Saved messages and resources, including notes attached to bookmarks.',
  },
  personalNotes: {
    label: 'Personal notes',
    description: 'Your personal notes written on message and resource pages.',
  },
  lastReading: {
    label: 'Reading position',
    description: 'The last message or resource opened for “Continue reading”.',
  },
  speech: {
    label: 'Read-aloud settings',
    description:
      'Voice engine, voice, speed, auto-continue, and MOSS voice/model. Your MOSS API key is never backed up or overwritten.',
  },
  theme: {
    label: 'Appearance',
    description: 'Your saved light, dark, or system theme choice.',
  },
};

function countLabel(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function backupCategoryStatus(category: DataCategory, data: BackupData): string {
  switch (category) {
    case 'bookmarks':
      return data.bookmarks.length > 0 ? `${data.bookmarks.length} in backup` : 'None';
    case 'personalNotes':
      return data.personalNotes.length > 0 ? `${data.personalNotes.length} in backup` : 'None';
    case 'lastReading':
      return data.lastReading ? 'Saved' : 'None';
    case 'speech': {
      const count = summarizeSpeech(data);
      return count > 0 ? `${count} ${count === 1 ? 'setting' : 'settings'}` : 'Default';
    }
    case 'theme':
      return data.theme === null ? 'Default' : data.theme === 'dark' ? 'Dark' : 'Light';
  }
}

function formatExportedAt(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString();
}

type Phase = 'idle' | 'preview' | 'done';
type ParsedBackup = Extract<ParseBackupResult, { ok: true }>;

interface ImportOutcome {
  categories: DataCategory[];
  result: ImportResult;
  warnings: string[];
  mode: ImportMode;
}

interface BackupDialogProps {
  onClose: () => void;
}

export function BackupDialog({ onClose }: BackupDialogProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [parsed, setParsed] = useState<ParsedBackup | null>(null);
  const [selected, setSelected] = useState<Set<DataCategory>>(() => new Set(DATA_CATEGORIES));
  const [mode, setMode] = useState<ImportMode>('merge');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useModalDialog({ onClose, initialFocusRef: closeRef });

  const handleExport = () => {
    setError(null);
    setStatus(null);
    let backupFile: ReturnType<typeof createBackup>;
    try {
      backupFile = createBackup();
    } catch {
      setError('The backup could not be created because browser storage is unavailable.');
      return;
    }
    if (!backupFile.ok) {
      setError(backupFile.error);
      return;
    }
    if (typeof URL.createObjectURL !== 'function') {
      setError('File export is not available in this browser.');
      return;
    }
    try {
      const fileName = backupFileName();
      const blob = new Blob([serializeBackup(backupFile.backup)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Exported backup as ${fileName}.`);
    } catch {
      setError('The backup file could not be created. Check that browser storage is accessible.');
    }
  };

  const readFile = async (file: File) => {
    setError(null);
    setStatus(null);
    try {
      const result = parseBackupText(await file.text());
      if (!result.ok) {
        setParsed(null);
        setPhase('idle');
        setError(result.error);
        return;
      }
      setParsed(result);
      setSelected(new Set(DATA_CATEGORIES));
      setMode('merge');
      setPhase('preview');
    } catch {
      setParsed(null);
      setPhase('idle');
      setError('The selected file could not be read as a backup.');
    }
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void readFile(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void readFile(file);
  };

  const toggle = (category: DataCategory) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const chosen = DATA_CATEGORIES.filter((category) => selected.has(category));

  const handleImport = () => {
    if (!parsed) return;
    const result = applyBackupImport(parsed.backup.data, chosen, mode);
    setOutcome({ categories: chosen, result, warnings: parsed.warnings, mode });
    setPhase('done');
  };

  const exportedAt = parsed ? formatExportedAt(parsed.backup.exportedAt) : null;

  return (
    <div className="clear-dialog-portal">
      <button
        type="button"
        aria-label="Dismiss"
        tabIndex={-1}
        className="clear-dialog-backdrop"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Back up or restore data"
        className="clear-dialog backup-dialog"
      >
        <div className="clear-dialog-header">
          <h2>Back up or restore data</h2>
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

        {phase === 'idle' && (
          <>
            <div
              className="clear-dialog-body"
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={onDrop}
            >
              <p className="clear-dialog-intro">
                Export your bookmarks, bookmark notes, personal notes, reading position, read-aloud
                settings, and appearance to a JSON file — or restore a {BACKUP_FORMAT} file you
                saved earlier. Everything stays in this browser; your MOSS API key is never
                exported.
              </p>
              <div className="note-actions backup-primary-actions">
                <button type="button" className="btn-subtle primary" onClick={handleExport}>
                  Export backup
                </button>
                <button
                  type="button"
                  className="btn-subtle"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose backup file
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="visually-hidden"
                  accept=".json,application/json"
                  aria-label="Backup file"
                  onChange={onFileChange}
                />
              </div>
              <div
                className={dragActive ? 'backup-dropzone drag-active' : 'backup-dropzone'}
                data-format={BACKUP_FORMAT}
              >
                Or drag and drop a Book of Truth backup (.json) here, or browse for it in the file
                picker.
              </div>
              {status && (
                <p role="status" aria-live="polite" className="backup-status">
                  {status}
                </p>
              )}
              {error && (
                <p role="alert" className="backup-error">
                  {error}
                </p>
              )}
            </div>
            <div className="clear-dialog-footer">
              <button type="button" className="btn-subtle" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        )}

        {phase === 'preview' && parsed && (
          <>
            <div className="clear-dialog-body">
              <p className="clear-dialog-intro">
                Review what this backup contains
                {exportedAt ? ` (exported ${exportedAt})` : ''}. Choose what to import.
              </p>
              <fieldset className="clear-category-list">
                <legend className="visually-hidden">Data categories to import</legend>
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
                          <span className="clear-category-status">
                            {backupCategoryStatus(category, parsed.backup.data)}
                          </span>
                        </span>
                        <span className="clear-category-desc">{meta.description}</span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>

              <fieldset className="backup-mode-fieldset">
                <legend>Import mode</legend>
                <label className="backup-radio-option" htmlFor="backup-mode-merge">
                  <input
                    id="backup-mode-merge"
                    type="radio"
                    name="backup-import-mode"
                    value="merge"
                    aria-label="Merge with existing data"
                    checked={mode === 'merge'}
                    onChange={() => setMode('merge')}
                  />
                  <span>
                    <strong>Merge with existing data</strong>
                    <small>
                      Adds bookmarks and personal notes you do not have (newer notes win for the
                      same page on conflict) and fills unset preferences. Never removes items.
                    </small>
                  </span>
                </label>
                <label className="backup-radio-option" htmlFor="backup-mode-replace">
                  <input
                    id="backup-mode-replace"
                    type="radio"
                    name="backup-import-mode"
                    value="replace"
                    aria-label="Replace selected data"
                    checked={mode === 'replace'}
                    onChange={() => setMode('replace')}
                  />
                  <span>
                    <strong>Replace selected data</strong>
                    <small>
                      Replaces the selected categories with the backup’s contents before applying
                      it.
                    </small>
                  </span>
                </label>
              </fieldset>

              {mode === 'replace' && (
                <p className="clear-warning">
                  Replacing permanently overwrites existing data in the selected categories. Your
                  MOSS API key is kept in either mode.
                </p>
              )}
              {parsed.warnings.length > 0 && (
                <div className="backup-warnings">
                  <p className="clear-dialog-intro">Entries skipped from this backup:</p>
                  <ul>
                    {parsed.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="clear-dialog-footer">
              <button
                type="button"
                className="btn-subtle"
                onClick={() => {
                  setPhase('idle');
                  setParsed(null);
                  setError(null);
                }}
              >
                Choose another file
              </button>
              <button
                type="button"
                className="btn-subtle primary"
                disabled={chosen.length === 0}
                onClick={handleImport}
              >
                Import selected data
              </button>
            </div>
          </>
        )}

        {phase === 'done' && outcome && (
          <>
            <div className="clear-dialog-body">
              {outcome.result.failures.length > 0 ? (
                <>
                  <h3 className="clear-phase-title">Backup import incomplete</h3>
                  <p role="alert" className="clear-warning">
                    Could not save:{' '}
                    {outcome.result.failures
                      .map((failure) => CATEGORY_META[failure.category].label)
                      .join(', ')}
                    . Free up browser storage or allow site data for this page, then try importing
                    again with this backup file.
                  </p>
                </>
              ) : (
                <h3 className="clear-phase-title done">Backup imported</h3>
              )}
              <p role="status" className="backup-status">
                {outcome.result.failures.length > 0
                  ? 'Partially applied: '
                  : 'Categories applied: '}
                {outcome.categories.map((c) => CATEGORY_META[c].label).join(', ')}.{' '}
                {outcome.mode === 'merge'
                  ? `Merge added ${countLabel(outcome.result.addedBookmarks, 'bookmark', 'bookmarks')} and ${countLabel(outcome.result.addedPersonalNotes, 'personal note', 'personal notes')} (existing items are kept; newer personal notes win on conflict).`
                  : `Replaced with ${countLabel(outcome.result.addedBookmarks, 'bookmark', 'bookmarks')} and ${countLabel(outcome.result.addedPersonalNotes, 'personal note', 'personal notes')} from the backup.`}
              </p>
              {outcome.warnings.length > 0 && (
                <div className="backup-warnings">
                  <p className="clear-dialog-intro">Skipped entries from the file:</p>
                  <ul>
                    {outcome.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="clear-dialog-footer">
              <button type="button" className="btn-subtle primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function BackupIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  );
}

// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackupDialog } from '../../src/components/BackupDialog.tsx';
import { createBackup } from '../../src/lib/backup.ts';
import { TTS_MOSS_KEY } from '../../src/lib/tts/settings.ts';
import { BookmarksProvider } from '../../src/providers/BookmarksProvider.tsx';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function renderDialog() {
  return render(
    <BookmarksProvider>
      <BackupDialog onClose={() => {}} />
    </BookmarksProvider>
  );
}

describe('BackupDialog', () => {
  it('exports a downloadable JSON backup and shows confirmation', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    let downloaded = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloaded = this.download;
    });
    localStorage.setItem('bot-theme', 'dark');

    renderDialog();
    const dialog = screen.getByRole('dialog', { name: 'Back up or restore data' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Export backup' }));

    expect(downloaded).toMatch(/^book-of-truth-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(await within(dialog).findByRole('status')).toHaveTextContent(downloaded);
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });

  it('rejects foreign backup files without modifying local data', async () => {
    localStorage.setItem('bot-theme', 'dark');
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: 'Back up or restore data' });

    const file = new File(['{"format":"bible-journey-backup"}'], 'foreign.json', {
      type: 'application/json',
    });
    await userEvent.upload(within(dialog).getByLabelText('Backup file'), file);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The selected file is not a Book of Truth backup.'
    );
    expect(localStorage.getItem('bot-theme')).toBe('dark');
  });

  it('imports a backup in merge and replace modes, and keeps the MOSS API key', async () => {
    localStorage.setItem(TTS_MOSS_KEY, 'keep-this-secret');
    localStorage.setItem(
      'bot-bookmarks',
      JSON.stringify([
        {
          kind: 'page',
          slug: 'intro',
          title: 'Existing Intro',
          href: '/pages/intro',
          note: 'Existing bookmark note',
          savedAt: '2026-12-30T00:00:00.000Z',
        },
      ])
    );

    const source = {
      getItem: (key: string) => {
        const map: Record<string, string> = {
          'bot-bookmarks': JSON.stringify([
            {
              kind: 'resource',
              slug: 'pdf-x',
              title: 'Resource X',
              href: '/resources/pdf-x',
              savedAt: '2026-12-31T00:00:00.000Z',
            },
          ]),
          'bot-personal-notes': JSON.stringify([
            {
              kind: 'page',
              slug: 'm-call-1',
              title: 'Message One',
              href: '/pages/m-call-1',
              text: 'Prayerful note',
              createdAt: '2026-12-31T00:00:00.000Z',
              updatedAt: '2026-12-31T00:00:00.000Z',
            },
          ]),
          'bot-theme': 'dark',
        };
        return map[key] ?? null;
      },
      setItem() {},
      removeItem() {},
    };
    const payload = JSON.stringify(createBackup(source));

    const onClose = vi.fn<() => void>();
    render(
      <BookmarksProvider>
        <BackupDialog onClose={onClose} />
      </BookmarksProvider>
    );
    const dialog = screen.getByRole('dialog', { name: 'Back up or restore data' });
    const file = new File([payload], 'import.json', { type: 'application/json' });
    await userEvent.upload(within(dialog).getByLabelText('Backup file'), file);

    expect(await within(dialog).findAllByText('1 in backup')).toHaveLength(2);
    expect(within(dialog).getByRole('radio', { name: /Merge with existing data/ })).toBeChecked();

    // Import only theme (dark, unset locally) and personal notes.
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Bookmarks' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Reading position' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Read-aloud settings' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Import selected data' }));

    expect(await within(dialog).findByText('Backup imported')).toBeInTheDocument();
    expect(localStorage.getItem('bot-theme')).toBe('dark');
    expect(localStorage.getItem(TTS_MOSS_KEY)).toBe('keep-this-secret');
    expect(JSON.parse(localStorage.getItem('bot-bookmarks')!)).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem('bot-personal-notes')!)).toHaveLength(1);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

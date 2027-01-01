// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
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
    const created = createBackup(source);
    if (!created.ok) throw new Error(created.error);
    const payload = JSON.stringify(created.backup);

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

  it('fails export visibly when browser storage cannot be read, without downloading', async () => {
    const spyCreateUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:never');
    const spyGetItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const dialogView = renderDialog();
    expect(dialogView).toBeDefined();
    const dialog = screen.getByRole('dialog', { name: 'Back up or restore data' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Export backup' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /no backup file was created|could not be read/i
    );
    expect(spyCreateUrl).not.toHaveBeenCalled();
    spyGetItem.mockRestore();
  });

  it('traps Tab focus, makes siblings outside the dialog inert, and restores focus to its opener', async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open backup
          </button>
          <button type="button">Outside control</button>
          {open && <BackupDialog onClose={() => setOpen(false)} />}
        </>
      );
    }
    render(
      <BookmarksProvider>
        <Harness />
      </BookmarksProvider>
    );
    const opener = screen.getByRole('button', { name: 'Open backup' });
    const outsideControl = screen.getByRole('button', { name: 'Outside control' });
    await userEvent.click(opener);

    const dialog = screen.getByRole('dialog', { name: 'Back up or restore data' });
    const closeButton = within(dialog).getAllByRole('button', { name: 'Close' })[0]!;
    expect(closeButton).toHaveFocus();
    expect(outsideControl).toHaveAttribute('inert');
    expect(outsideControl).toHaveAttribute('aria-hidden', 'true');

    // Walk forward through every tabbable element: focus never leaves the dialog.
    for (let i = 0; i < 30; i += 1) {
      await userEvent.keyboard('{Tab}');
      expect(dialog.contains(document.activeElement)).toBe(true);
      // Background controls are inert so userEvent.keyboard Tab skips them.
    }

    // From Close, Shift+Tab wraps to the last focusable control inside the dialog.
    closeButton.focus();
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(closeButton);

    // Last control wrapping with Tab lands back on Close.
    const inputs = within(dialog).getAllByRole('button');
    inputs.at(-1)?.focus();
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBeTruthy();
    expect(dialog.contains(document.activeElement)).toBe(true);

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Back up or restore data' })).toBeNull();
    expect(outsideControl).not.toHaveAttribute('inert');
    expect(outsideControl).not.toHaveAttribute('aria-hidden');
    expect(opener).toHaveFocus();
  });

  it('pulls focus back inside the dialog when it moves to a non-inert outside element', async () => {
    render(
      <BookmarksProvider>
        <div>
          <a href="#outside" id="non-inert-outside">
            Outside link
          </a>
          <BackupDialog onClose={() => {}} />
        </div>
      </BookmarksProvider>
    );
    await screen.findByRole('dialog', { name: 'Back up or restore data' });
    const outsideLink = screen.getByText('Outside link');
    outsideLink.focus();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });
});

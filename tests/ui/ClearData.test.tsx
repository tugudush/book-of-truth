// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClearDataDialog } from '../../src/components/ClearDataDialog.tsx';
import { AppLayout } from '../../src/app/layout/AppLayout.tsx';
import { clearDataCache } from '../../src/lib/data.ts';
import { ArchiveProvider } from '../../src/providers/ArchiveProvider.tsx';
import { BookmarksProvider } from '../../src/providers/BookmarksProvider.tsx';
import { SpeechProvider } from '../../src/providers/SpeechProvider.tsx';
import { ThemeProvider } from '../../src/providers/ThemeProvider.tsx';
import { installFakeSpeech, removeFakeSpeech } from './speechStub.ts';

function stubDataFetch(): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const rel = url.replace(/^\/data\//, '');
    try {
      const body = readFileSync(path.join(process.cwd(), 'public', 'data', rel), 'utf8');
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

const SEED_BOOKMARK = {
  kind: 'page',
  slug: 'intro',
  title: 'Book of Truth: Introduction',
  href: '/pages/intro',
  savedAt: '2026-01-01T00:00:00.000Z',
};

function seedPosition() {
  localStorage.setItem(
    'bot-last-reading',
    JSON.stringify({
      kind: 'page',
      slug: 'intro',
      title: 'Book of Truth: Introduction',
      href: '/pages/intro',
      savedAt: '2026-01-01T00:00:00.000Z',
    })
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearDataCache();
  installFakeSpeech();
  stubDataFetch();
});

afterEach(() => {
  vi.restoreAllMocks();
  removeFakeSpeech();
  localStorage.clear();
  sessionStorage.clear();
});

describe('ClearDataDialog', () => {
  it('selects all by default and requires confirmation before clearing', async () => {
    localStorage.setItem('bot-bookmarks', JSON.stringify([SEED_BOOKMARK]));
    seedPosition();
    const onClose = vi.fn<() => void>();
    render(
      <BookmarksProvider>
        <ClearDataDialog onClose={onClose} />
      </BookmarksProvider>
    );

    const dialog = screen.getByRole('dialog', { name: 'Clear app data' });
    expect(within(dialog).getByRole('checkbox', { name: 'Select all' })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: 'Bookmarks' })).toBeChecked();
    expect(within(dialog).getByText('1 saved')).toBeInTheDocument();
    expect(within(dialog).getByText('Saved')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear selected data' }));
    expect(within(dialog).getByText(/permanently deletes/)).toBeInTheDocument();
    // Not cleared yet.
    expect(localStorage.getItem('bot-bookmarks')).not.toBeNull();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
    expect(within(dialog).getByRole('checkbox', { name: 'Bookmarks' })).toBeChecked();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear selected data' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, clear data' }));

    expect(await within(dialog).findByText('Data cleared')).toBeInTheDocument();
    expect(localStorage.getItem('bot-bookmarks')).toBeNull();
    expect(localStorage.getItem('bot-last-reading')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('supports selective clearing and disables the clear button when nothing is selected', async () => {
    localStorage.setItem('bot-bookmarks', JSON.stringify([SEED_BOOKMARK]));
    seedPosition();
    localStorage.setItem('bot-theme', 'dark');
    sessionStorage.setItem('bot-tts-moss-key', 'session-secret');

    render(
      <BookmarksProvider>
        <ClearDataDialog onClose={() => {}} />
      </BookmarksProvider>
    );
    const dialog = screen.getByRole('dialog', { name: 'Clear app data' });

    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Select all' }));
    const clearBtn = within(dialog).getByRole('button', { name: 'Clear selected data' });
    expect(clearBtn).toBeDisabled();

    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Reading position' }));
    await userEvent.click(clearBtn);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, clear data' }));
    await within(dialog).findByText('Data cleared');

    expect(localStorage.getItem('bot-last-reading')).toBeNull();
    expect(localStorage.getItem('bot-bookmarks')).not.toBeNull();
    expect(localStorage.getItem('bot-theme')).toBe('dark');
  });

  it('closes on Escape without clearing', async () => {
    seedPosition();
    const onClose = vi.fn<() => void>();
    render(<ClearDataDialog onClose={onClose} />);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('bot-last-reading')).not.toBeNull();
  });

  it('shows a failure message when local storage blocks writes/removals', async () => {
    seedPosition();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<ClearDataDialog onClose={() => {}} clearAudioCache={async () => true} />);
    const dialog = screen.getByRole('dialog', { name: 'Clear app data' });

    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Select all' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Reading position' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear selected data' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, clear data' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /This browser blocked local storage/
    );
  });

  it('waits for audio cache removal and reports when cached MOSS audio cannot be deleted', async () => {
    let finishCache!: (ok: boolean) => void;
    const pendingCache = new Promise<boolean>((resolve) => {
      finishCache = resolve;
    });
    const clearAudioCache = vi.fn<() => Promise<boolean>>(() => pendingCache);

    localStorage.setItem('bot-tts-rate', '1.5');
    render(<ClearDataDialog onClose={() => {}} clearAudioCache={clearAudioCache} />);
    const dialog = screen.getByRole('dialog', { name: 'Clear app data' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Select all' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Read-aloud settings/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear selected data' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, clear data' }));

    expect(clearAudioCache).toHaveBeenCalledOnce();
    expect(localStorage.getItem('bot-tts-rate')).toBeNull();
    expect(within(dialog).queryByRole('heading', { name: 'Data cleared' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Clearing…' })).toBeDisabled();

    finishCache(false);
    expect(await within(dialog).findByText('Data could not be fully cleared')).toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      /cached MOSS audio could not be removed/
    );
    expect(within(dialog).queryByText(/This browser blocked local storage/)).toBeNull();
  });

  it('completes without deleting audio cache when speech is not selected', async () => {
    seedPosition();
    const clearAudioCache = vi.fn<() => Promise<boolean>>(async () => true);
    render(<ClearDataDialog onClose={() => {}} clearAudioCache={clearAudioCache} />);
    const dialog = screen.getByRole('dialog', { name: 'Clear app data' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Select all' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Reading position' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear selected data' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, clear data' }));

    await within(dialog).findByRole('heading', { name: 'Data cleared' });
    expect(clearAudioCache).not.toHaveBeenCalled();
  });
});

describe('AppLayout Clear app data integration', () => {
  function renderLayout() {
    return render(
      <MemoryRouter initialEntries={['/bookmarks']}>
        <ThemeProvider>
          <BookmarksProvider>
            <ArchiveProvider>
              <SpeechProvider>
                <Routes>
                  <Route element={<AppLayout />}>
                    <Route path="*" element={<div>Page body</div>} />
                  </Route>
                </Routes>
              </SpeechProvider>
            </ArchiveProvider>
          </BookmarksProvider>
        </ThemeProvider>
      </MemoryRouter>
    );
  }

  it('clears bookmarks, reading position, and theme live from the header dialog', async () => {
    localStorage.setItem('bot-bookmarks', JSON.stringify([SEED_BOOKMARK]));
    seedPosition();
    localStorage.setItem('bot-theme', 'dark');
    localStorage.setItem('bot-tts-rate', '1.5');

    renderLayout();
    expect(await screen.findByRole('button', { name: 'Clear app data' })).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('dark'));

    await userEvent.click(screen.getByRole('button', { name: 'Clear app data' }));
    // Deselect speech so we verify selective preservation too.
    await userEvent.click(screen.getByRole('checkbox', { name: /Read-aloud settings/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear selected data' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, clear data' }));

    await screen.findByRole('heading', { name: 'Data cleared' });
    expect(localStorage.getItem('bot-bookmarks')).toBeNull();
    expect(localStorage.getItem('bot-last-reading')).toBeNull();
    expect(localStorage.getItem('bot-theme')).toBeNull();
    // Speech category was deselected, so it stays.
    expect(localStorage.getItem('bot-tts-rate')).toBe('1.5');
    // Theme reverts to system immediately in the live provider.
    expect(document.documentElement.getAttribute('data-theme')).toBeNull();
    // Header bookmark count goes back to empty.
    expect(document.querySelector('[data-bookmark-count]')).toHaveTextContent('');

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Clear app data' })).toBeNull();
  });

  it('contain Tab focus, close on Escape once, and return focus to the header trigger', async () => {
    renderLayout();
    const opener = await screen.findByRole('button', { name: 'Clear app data' });
    const pageHeadingTrigger = screen.getByRole('link', { name: 'Contents' });
    opener.focus();
    await userEvent.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', { name: 'Clear app data' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(pageHeadingTrigger).not.toBeNull();

    // Background navigation inside header is inert while dialog is open.
    const header = opener.closest('header');
    expect(header?.getAttribute('inert')).not.toBeNull();
    expect(header?.getAttribute('aria-hidden')).toBe('true');

    for (let i = 0; i < 30; i += 1) {
      await userEvent.keyboard(i % 5 === 4 ? '{Shift>}{Tab}{/Shift}' : '{Tab}');
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Clear app data' })).toBeNull();
    expect(header?.hasAttribute('inert')).toBe(false);
    expect(header?.getAttribute('aria-hidden')).not.toBe('true');
    expect(opener).toHaveFocus();
  });
});

// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourcesPage } from '../../src/app/routes/ResourcesPage.tsx';
import { clearDataCache } from '../../src/lib/data.ts';
import { ArchiveProvider } from '../../src/providers/ArchiveProvider.tsx';

beforeEach(() => {
  clearDataCache();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const rel = url.replace(/^\/data\//, '').replace(/^\//, '');
    try {
      const body = readFileSync(path.join(process.cwd(), 'public', 'data', rel), 'utf8');
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  clearDataCache();
});

describe('ResourcesPage direct downloads and read-text links', () => {
  it('shows direct PDF downloads and adjacent Read text links with no nested anchors', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/resources']}>
        <ArchiveProvider>
          <ResourcesPage />
        </ArchiveProvider>
      </MemoryRouter>
    );

    await screen.findByText(/61 resources from the site's Downloads section/);
    const directDownloadLinks = container.querySelectorAll('ul.toc li a[download]');
    expect(directDownloadLinks).toHaveLength(43);
    expect(container.querySelector('ul.toc a a')).toBeNull();

    const firstDownload = directDownloadLinks[0] as HTMLAnchorElement;
    const wrapper = firstDownload.closest('.toc-links');
    expect(wrapper).not.toBeNull();
    const readLink = within(wrapper as HTMLElement).getByRole('link', { name: 'Read text' });
    expect(readLink.getAttribute('href')).toMatch(/^\/resources\/.+/);
  });
});

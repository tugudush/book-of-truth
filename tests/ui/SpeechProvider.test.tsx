// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router';
import { useEffect, useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ListenBar } from '../../src/components/ListenBar.tsx';
import { SpeechProvider, useSpeech } from '../../src/providers/SpeechProvider.tsx';
import { installFakeSpeech, removeFakeSpeech, type FakeSpeech } from './speechStub.ts';

interface PageProps {
  slug: string;
  title: string;
  text: string;
  next: { slug: string; href: string } | null;
}

function SpeechPage({ slug, title, text, next }: PageProps) {
  const { setPage, clearPage } = useSpeech();
  const articleRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const article = articleRef.current;
    if (!article) return;
    setPage({ slug, title, next, getRoots: () => [article] });
    return () => clearPage(slug);
  }, [slug, title, next, setPage, clearPage]);

  return (
    <>
      <h1>{title}</h1>
      <Link to="/">Leave</Link>
      <ListenBar />
      <article ref={articleRef}>
        <p>{text}</p>
      </article>
    </>
  );
}

const nextOfA = { slug: 'page-b', href: '/pages/page-b' };

function renderRoutes() {
  const router = createMemoryRouter(
    [
      {
        element: (
          <SpeechProvider>
            <Outlet />
          </SpeechProvider>
        ),
        children: [
          { path: '/', element: <div>Home</div> },
          {
            path: '/pages/page-a',
            element: <SpeechPage slug="page-a" title="Page A" text="Alpha text." next={nextOfA} />,
          },
          {
            path: '/pages/page-b',
            element: <SpeechPage slug="page-b" title="Page B" text="Beta text." next={null} />,
          },
        ],
      },
    ],
    { initialEntries: ['/pages/page-a'] }
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  removeFakeSpeech();
});

describe('SpeechProvider continuation', () => {
  it('continues on the next route with the same engine and no cancel', async () => {
    localStorage.setItem('bot-tts-auto-next', 'on');
    const speech: FakeSpeech = installFakeSpeech({ utterMs: 3 });
    renderRoutes();

    await userEvent.click(await screen.findByRole('button', { name: 'Listen to this message' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page B' }, { timeout: 3000 })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Pause reading' }, { timeout: 3000 })
    ).toBeInTheDocument();

    await waitFor(() =>
      expect(speech.log.some((entry) => entry.text === 'Page B. Beta text.')).toBe(true)
    );
    expect(speech.log.some((entry) => entry.text === 'Page A. Alpha text.')).toBe(true);
    expect(speech.log.filter((entry) => entry.type === 'cancel')).toHaveLength(0);
    expect(
      screen.queryByText('Your browser blocked speech. Press play again.')
    ).not.toBeInTheDocument();
  });

  it('shows Continue reading when autoplay is blocked on the next route', async () => {
    localStorage.setItem('bot-tts-auto-next', 'on');
    // Page A speaks one block (the paragraph); fail on page B's first utterance.
    const speech = installFakeSpeech({ utterMs: 3, failAfterSpeaks: 1 });
    renderRoutes();

    await userEvent.click(await screen.findByRole('button', { name: 'Listen to this message' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Page B' }, { timeout: 3000 })
    ).toBeInTheDocument();
    const continueButton = await screen.findByRole('button', { name: 'Continue reading' });
    expect(continueButton).toBeInTheDocument();
    expect(
      screen.queryByText('Your browser blocked speech. Press play again.')
    ).not.toBeInTheDocument();

    speech.state.failAfterSpeaks = Number.POSITIVE_INFINITY;
    await userEvent.click(continueButton);
    expect(
      await screen.findByRole('button', { name: 'Pause reading' }, { timeout: 3000 })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(speech.log.some((entry) => entry.text === 'Page B. Beta text.')).toBe(true)
    );
  });

  it('speaks the page title together with the first paragraph as one utterance', async () => {
    const speech: FakeSpeech = installFakeSpeech({ hold: true });
    renderRoutes();

    await userEvent.click(await screen.findByRole('button', { name: 'Listen to this message' }));

    await waitFor(() =>
      expect(speech.log.filter((entry) => entry.type === 'speak')).toHaveLength(1)
    );
    expect(speech.log[0].text).toBe('Page A. Alpha text.');
  });

  it('stops reading when leaving a readable page for a non-reading route', async () => {
    const speech = installFakeSpeech({ hold: true });
    renderRoutes();

    await userEvent.click(await screen.findByRole('button', { name: 'Listen to this message' }));
    expect(await screen.findByRole('button', { name: 'Pause reading' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Leave' }));
    expect(await screen.findByText('Home')).toBeInTheDocument();
    await waitFor(() => expect(speech.log.some((entry) => entry.type === 'cancel')).toBe(true));
  });
});

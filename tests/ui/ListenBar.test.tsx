// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { useEffect, useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { BlockPlayButtons } from '../../src/components/BlockPlayButtons.tsx';
import { ListenBar } from '../../src/components/ListenBar.tsx';
import { SpeechProvider, useSpeech } from '../../src/providers/SpeechProvider.tsx';
import { installFakeSpeech, removeFakeSpeech } from './speechStub.ts';

function TestPage() {
  const { blocks, setPage, play } = useSpeech();
  const h1Ref = useRef<HTMLHeadingElement>(null);
  const articleRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const h1 = h1Ref.current;
    const article = articleRef.current;
    if (!h1 || !article) return;
    setPage({ slug: 'test', next: null, getRoots: () => [h1, article] });
  }, [setPage]);

  return (
    <>
      <h1 ref={h1Ref} dangerouslySetInnerHTML={{ __html: 'Test title' }} />
      <ListenBar />
      <article
        ref={articleRef}
        dangerouslySetInnerHTML={{
          __html: '<p>First paragraph.</p><p>Second paragraph.</p>',
        }}
      />
      <BlockPlayButtons blocks={blocks} onPlay={(index) => play(index)} />
    </>
  );
}

function renderBar() {
  return render(
    <MemoryRouter>
      <SpeechProvider>
        <TestPage />
      </SpeechProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  removeFakeSpeech();
});

describe('ListenBar', () => {
  it('shows the paragraph count and toggles play, pause, resume and stop', async () => {
    installFakeSpeech({ hold: true });
    renderBar();

    const main = await screen.findByRole('button', { name: 'Listen to this message' });
    expect(screen.getByText('3 paragraphs')).toBeInTheDocument();

    await userEvent.click(main);
    expect(await screen.findByRole('button', { name: 'Pause reading' })).toHaveAttribute(
      'data-state',
      'playing'
    );
    expect(screen.getByText('Paragraph 1 of 3')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Pause reading' }));
    expect(await screen.findByRole('button', { name: 'Resume reading' })).toHaveAttribute(
      'data-state',
      'paused'
    );

    await userEvent.click(screen.getByRole('button', { name: 'Resume reading' }));
    expect(await screen.findByRole('button', { name: 'Pause reading' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Stop reading' }));
    expect(
      await screen.findByRole('button', { name: 'Listen to this message' })
    ).toBeInTheDocument();
    expect(screen.getByText('3 paragraphs')).toBeInTheDocument();
  });

  it('starts from the chosen paragraph with the per-block buttons', async () => {
    installFakeSpeech({ hold: true });
    renderBar();

    const blockButton = await screen.findByRole('button', { name: 'Read from paragraph 2' });
    await userEvent.click(blockButton);
    expect(await screen.findByRole('button', { name: 'Pause reading' })).toBeInTheDocument();
    expect(screen.getByText('Paragraph 2 of 3')).toBeInTheDocument();
  });

  it('opens the settings popover, closes on Escape, and persists rate and auto-next', async () => {
    installFakeSpeech();
    renderBar();

    const settings = await screen.findByRole('button', { name: 'Voice and speed' });
    await userEvent.click(settings);
    const engineSelect = screen.getByLabelText('Voice engine');
    expect(engineSelect).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    expect(document.getElementById('listen-popover')).toHaveAttribute('hidden');
    expect(settings).toHaveFocus();

    await userEvent.click(settings);
    fireEvent.input(screen.getByLabelText(/^Speed/), { target: { value: '1.5' } });
    expect(screen.getByText('1.5×')).toBeInTheDocument();
    expect(localStorage.getItem('bot-tts-rate')).toBe('1.5');

    await userEvent.click(screen.getByLabelText('Continue to the next message'));
    expect(localStorage.getItem('bot-tts-auto-next')).toBe('on');
  });

  it('shows the alert when speech is blocked and Dismiss clears it', async () => {
    installFakeSpeech({ failCode: 'not-allowed' });
    renderBar();

    await userEvent.click(await screen.findByRole('button', { name: 'Listen to this message' }));
    const message = await screen.findByText('Your browser blocked speech. Press play again.');
    expect(message).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(
        screen.queryByText('Your browser blocked speech. Press play again.')
      ).not.toBeInTheDocument()
    );
  });

  it('stays hidden when no speech engine is supported', async () => {
    removeFakeSpeech();
    Object.defineProperty(window, 'Audio', { value: undefined, configurable: true });
    Object.defineProperty(URL, 'createObjectURL', { value: undefined, configurable: true });
    renderBar();

    await waitFor(() => {
      const bar = document.querySelector('.listen-bar');
      expect(bar).not.toBeNull();
      expect(bar).toHaveAttribute('hidden');
    });
  });
});

import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildBlockSegments, splitIntoUtterances } from '../src/lib/tts/segments.ts';
import { normalizeSpeechText } from '../src/lib/tts/text.ts';
import { MAX_UTTERANCE_CHARS } from '../src/lib/tts/types.ts';

test('splitIntoUtterances returns one utterance for a short sentence', () => {
  assert.deepEqual(splitIntoUtterances('Hello world.'), ['Hello world.']);
  assert.deepEqual(splitIntoUtterances('   '), []);
});

test('splitIntoUtterances packs sentences up to the limit and joins back to the input', () => {
  const text = 'First sentence. Second sentence. Third sentence.';
  const chunks = splitIntoUtterances(text, 40);
  for (const chunk of chunks) assert.ok(chunk.length <= 40, chunk);
  assert.equal(chunks.join(' '), text);
});

test('splitIntoUtterances splits a long sentence at commas, then words, never mid-word', () => {
  const sentence = `${'word '.repeat(40).trim()}.`;
  const chunks = splitIntoUtterances(sentence, 50);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) assert.ok(chunk.length <= 50, chunk);
  assert.equal(chunks.join(' '), sentence);

  const comma = `${'alpha beta, '.repeat(12)}end.`;
  const commaChunks = splitIntoUtterances(comma, 30);
  for (const chunk of commaChunks) assert.ok(chunk.length <= 30, chunk);
  assert.equal(commaChunks.join(' '), comma);
});

test('splitIntoUtterances does not split after abbreviations, decimals, or ellipses', () => {
  assert.deepEqual(splitIntoUtterances('St. Paul wrote to the Romans.', 80), [
    'St. Paul wrote to the Romans.',
  ]);
  assert.deepEqual(splitIntoUtterances('Received at 3.30pm today.', 80), [
    'Received at 3.30pm today.',
  ]);
  assert.deepEqual(splitIntoUtterances('Pause.... Then continue.', 15), [
    'Pause....',
    'Then continue.',
  ]);
  assert.deepEqual(splitIntoUtterances('Gen. 3 says so.', 80), ['Gen. 3 says so.']);
});

test('buildBlockSegments keeps block indices and marks block starts', () => {
  const segments = buildBlockSegments(
    [{ text: 'First block.' }, { text: 'Second block has two sentences. And another.' }],
    30
  );
  assert.equal(segments[0].kind, 'block');
  assert.equal(segments[0].blockIndex, 0);
  assert.equal(segments[0].isStart, true);
  const second = segments.filter((s) => s.blockIndex === 1);
  assert.equal(second[0].isStart, true);
  assert.ok(second.every((s, i) => (i === 0) === s.isStart));
});

test('corpus sweep: every message page block splits within the browser and MOSS limits', () => {
  const messages = JSON.parse(
    readFileSync(path.join(process.cwd(), 'data', 'messages.json'), 'utf8')
  );
  const pages = [messages.intro];
  for (const section of messages.sections) {
    for (const group of section.groups) {
      for (const page of group.pages) pages.push(page);
    }
  }
  assert.equal(pages.length, 1510);

  let blockCount = 0;
  let segmentCount = 0;
  for (const page of pages) {
    // The rendered text is the page's plain text; use it as one block to
    // exercise the splitter on the real corpus.
    const text = normalizeSpeechText(page.bodyText);
    const blocks = [{ text }];
    const browserSegments = buildBlockSegments(blocks, MAX_UTTERANCE_CHARS);
    assert.ok(browserSegments.length >= 1, page.slug);
    for (const segment of browserSegments) {
      assert.ok(
        segment.text.length <= MAX_UTTERANCE_CHARS || !segment.text.includes(' '),
        `${page.slug}: segment too long (${segment.text.length})`
      );
    }
    assert.equal(
      browserSegments.map((s) => s.text).join(' '),
      text,
      `${page.slug}: join invariant (browser)`
    );
    const mossSegments = buildBlockSegments(blocks, 1200);
    assert.equal(
      mossSegments.map((s) => s.text).join(' '),
      text,
      `${page.slug}: join invariant (moss)`
    );
    blockCount += blocks.length;
    segmentCount += browserSegments.length;
  }
  assert.equal(blockCount, 1510);
  assert.ok(segmentCount > 1500);
});

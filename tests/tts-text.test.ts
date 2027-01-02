import { test } from 'vitest';
import assert from 'node:assert/strict';
import { decodeEntities, htmlToSpeechText, normalizeSpeechText } from '../src/lib/tts/text.ts';

test('normalizeSpeechText collapses whitespace and trims', () => {
  assert.equal(normalizeSpeechText('  hello\n\t world  '), 'hello world');
  assert.equal(normalizeSpeechText('a\u00a0\u00a0b'), 'a b');
  assert.equal(normalizeSpeechText(''), '');
  assert.equal(normalizeSpeechText('   '), '');
});

test('normalizeSpeechText normalises typographic characters without changing wording', () => {
  assert.equal(normalizeSpeechText('God\u2019s children'), "God's children");
  assert.equal(normalizeSpeechText('\u201cPeace\u201d'), '"Peace"');
  assert.equal(normalizeSpeechText('Pause\u2026'), 'Pause...');
  assert.equal(normalizeSpeechText('one\u2014two'), 'one, two');
  assert.equal(normalizeSpeechText('verses 3\u20134'), 'verses 3 to 4');
  assert.equal(normalizeSpeechText('St. Paul said (see note)'), 'St. Paul said (see note)');
});

test('normalizeSpeechText skips unfilled saint name-blank placeholders for speech', () => {
  assert.equal(
    normalizeSpeechText(
      'Ask your favourite saint(s) to join you in prayer and to intercede for you and your family: Saint(s) ______________, join me in these prayers and act as an intercessor for me and my family. Amen.'
    ),
    'Ask your favourite saint(s) to join you in prayer and to intercede for you and your family: Join me in these prayers and act as an intercessor for me and my family. Amen.'
  );
  assert.equal(
    normalizeSpeechText('Saint(s) _____ join us in these prayers. Amen.'),
    'Join us in these prayers. Amen.'
  );
});

test('normalizeSpeechText drops a leading Prayer: label only at the start', () => {
  assert.equal(
    normalizeSpeechText('Prayer: Jesus forgive me, for I have sinned.'),
    'Jesus forgive me, for I have sinned.'
  );
  assert.equal(
    normalizeSpeechText('A short prayer: Jesus forgive me.'),
    'A short prayer: Jesus forgive me.'
  );
});

test('decodeEntities decodes named and numeric entities', () => {
  assert.equal(
    decodeEntities('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;'),
    'a & b <c> "d" \'e\''
  );
  assert.equal(decodeEntities('x&nbsp;y'), 'x y');
  assert.equal(decodeEntities('&#65;&#x42;'), 'AB');
  assert.equal(decodeEntities('&bogus;'), '&bogus;');
});

test('htmlToSpeechText strips tags and normalises', () => {
  assert.equal(
    htmlToSpeechText('<p>First <b>bold</b><br/>second</p><p>third &amp; fourth</p>'),
    'First bold second third & fourth'
  );
});

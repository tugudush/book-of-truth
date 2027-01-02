import { test } from 'vitest';
import assert from 'node:assert/strict';
import { detectMessageSender } from '../src/lib/tts/speaker.ts';
import { withLeadingTitle } from '../src/lib/tts/extract.ts';

function blocks(texts: string[]) {
  return texts.map((text, index) => ({ index, text, ranges: [] }));
}

test('detects Jesus messages from standalone and multi-paragraph sign-offs', () => {
  assert.equal(detectMessageSender(blocks(['My dearly beloved daughter…', 'Your Jesus'])), 'jesus');
  assert.equal(
    detectMessageSender(
      blocks(['Body paragraph with words.', 'Your beloved Jesus Christ', 'Saviour of Mankind'])
    ),
    'jesus'
  );
  assert.equal(detectMessageSender(blocks(['Body.', 'Your loving Saviour Jesus Christ'])), 'jesus');
  assert.equal(
    detectMessageSender(blocks(['Body.', 'My beloved.', 'Your beloved Saviour, Jesus Christ'])),
    'jesus'
  );
});

test('detects Mary messages from Mary closings and title prefixes', () => {
  assert.equal(
    detectMessageSender(
      blocks(['Long body paragraph.', 'Your beloved Mother', 'Mother of Salvation'])
    ),
    'mary'
  );
  assert.equal(
    detectMessageSender(blocks(['Mary words.', 'Your beloved Mother Mother of Salvation'])),
    'mary'
  );
  assert.equal(detectMessageSender(blocks(['Body.', 'Your loving Mother'])), 'mary');
  assert.equal(detectMessageSender(blocks(['Body.', 'Mother of God'])), 'mary');
  assert.equal(detectMessageSender(blocks(['Amen. Your Mother'])), 'mary');
  assert.equal(detectMessageSender(blocks(['Blessings.', 'Mother of Peace and Hope'])), 'mary');
  assert.equal(
    detectMessageSender(blocks(['Since the start.', 'Love and Peace Our Lady of the Roses'])),
    'mary'
  );

  const titled = withLeadingTitle(
    blocks(['A short message closed after one clause', 'Your Mother']),
    'Mother Of Salvation: The Enemies Of God Will Commit Terrible Sacrileges'
  );
  assert.equal(detectMessageSender(titled), 'mary');

  const leadOnly = withLeadingTitle(
    blocks(['Short body without explicit sign-off']),
    'Virgin Mary: Temporary Peace'
  );
  assert.equal(detectMessageSender(leadOnly), 'mary');
});

test('handles sign-offs that remain inline at the end of the last paragraph', () => {
  const inline = blocks([
    'Body opening.',
    'Then you will help lead My army along with other nations towards My Glorious Kingdom. Your Jesus',
  ]);
  assert.equal(detectMessageSender(inline), 'jesus');
  assert.equal(
    detectMessageSender(blocks(['Dear readers.', 'Your beloved Friend', 'Jesus'])),
    'jesus'
  );
  assert.equal(
    detectMessageSender(
      blocks([
        'Long body ending. Sacred Heart. Rest now My child. Your loving Christ Jesus.',
        'Your loving Saviour.',
      ])
    ),
    'jesus'
  );
  assert.equal(
    detectMessageSender(
      blocks(['I Am Jesus Christ King and Saviour of all Mankind and Eternal Judge'])
    ),
    'jesus'
  );
});

test('returns null for other or missing sign-offs instead of forcing a sender voice', () => {
  assert.equal(
    detectMessageSender(
      blocks(['Children, be brave.', 'Your beloved Father', 'God the Most High'])
    ),
    null
  );
  assert.equal(detectMessageSender(blocks(['Speak of Our Mother and Jesus in the body.'])), null);
  assert.equal(detectMessageSender([]), null);
});

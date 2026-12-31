import { test } from 'vitest';
import assert from 'node:assert/strict';
import { describeVoice, pickVoice, sortVoices } from '../src/lib/tts/voices.ts';

function voice(overrides = {}) {
  return {
    voiceURI: 'uri',
    name: 'Voice',
    lang: 'en-US',
    localService: true,
    default: false,
    ...overrides,
  };
}

test('pickVoice prefers the saved voice, then local English default', () => {
  const voices = [
    voice({ voiceURI: 'fr', name: 'French', lang: 'fr-FR' }),
    voice({ voiceURI: 'remote', name: 'Remote', localService: false }),
    voice({ voiceURI: 'local', name: 'Local', localService: true }),
    voice({ voiceURI: 'default', name: 'Default', localService: true, default: true }),
  ];
  assert.equal(pickVoice(voices, 'remote')?.voiceURI, 'remote');
  assert.equal(pickVoice(voices, 'missing')?.voiceURI, 'default');
  assert.equal(pickVoice(voices, null)?.voiceURI, 'default');
});

test('pickVoice falls back to local English, then any English, then null', () => {
  const remoteEnglish = voice({ voiceURI: 'remote', localService: false });
  const localEnglish = voice({ voiceURI: 'local', localService: true });
  assert.equal(pickVoice([remoteEnglish, localEnglish], null)?.voiceURI, 'local');
  assert.equal(pickVoice([remoteEnglish], null)?.voiceURI, 'remote');
  assert.equal(pickVoice([voice({ voiceURI: 'fr', lang: 'fr-FR' })], null), null);
  assert.equal(pickVoice([], null), null);
});

test('sortVoices dedupes, puts English and local first, then sorts by name', () => {
  const sorted = sortVoices([
    voice({ voiceURI: 'fr', name: 'Zed', lang: 'fr-FR' }),
    voice({ voiceURI: 'b', name: 'Beta', localService: false }),
    voice({ voiceURI: 'a', name: 'Alpha', localService: true }),
    voice({ voiceURI: 'a', name: 'Alpha duplicate', localService: true }),
    voice({ voiceURI: 'c', name: 'Gamma', localService: true }),
  ]);
  assert.deepEqual(
    sorted.map((v) => v.voiceURI),
    ['a', 'c', 'b', 'fr']
  );
});

test('describeVoice marks network voices', () => {
  assert.equal(describeVoice(voice({ name: 'Local' })), 'Local (en-US)');
  assert.equal(
    describeVoice(voice({ name: 'Remote', localService: false })),
    'Remote (en-US, network)'
  );
});

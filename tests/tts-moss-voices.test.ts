import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  describeMossVoice,
  mossVoiceToSpeechVoice,
  pickMossVoice,
  sortMossVoices,
} from '../src/lib/tts/moss/voices.ts';
import {
  DEFAULT_MOSS_VOICE_FILTER,
  isMossVoiceId,
  toMossVoiceQuery,
} from '../src/lib/tts/moss/voiceFilters.ts';

function voice(overrides = {}) {
  return {
    id: 'id',
    name: 'Name',
    language: 'English',
    tags: [],
    voiceTags: [],
    ...overrides,
  };
}

test('sortMossVoices dedupes and puts the default and English voices first', () => {
  const sorted = sortMossVoices(
    [
      voice({ id: 'fr', name: 'French', language: 'French' }),
      voice({ id: 'b', name: 'Beta', language: 'English' }),
      voice({ id: 'a', name: 'Alpha', language: 'English' }),
      voice({ id: 'a', name: 'Duplicate' }),
    ],
    'b'
  );
  assert.deepEqual(
    sorted.map((v) => v.id),
    ['b', 'a', 'fr']
  );
});

test('pickMossVoice prefers the saved voice, then English, then first', () => {
  const voices = [
    voice({ id: 'fr', language: 'French' }),
    voice({ id: 'en', language: 'English' }),
  ];
  assert.equal(pickMossVoice(voices, 'fr')?.id, 'fr');
  assert.equal(pickMossVoice(voices, 'missing')?.id, 'en');
  assert.equal(pickMossVoice([], 'x'), null);
});

test('describeMossVoice lists details and mossVoiceToSpeechVoice maps ids', () => {
  const v = voice({ id: 'v1', name: 'Voice', accent: 'American', gender: 'female' });
  assert.equal(describeMossVoice(v), 'Voice (English, American, female)');
  assert.equal(mossVoiceToSpeechVoice(v).voiceURI, 'v1');
  assert.equal(mossVoiceToSpeechVoice(v).localService, false);
});

test('toMossVoiceQuery applies the default narration filter and pages', () => {
  const query = toMossVoiceQuery(DEFAULT_MOSS_VOICE_FILTER);
  assert.equal(query.language, 'en-US');
  assert.equal(query.limit, 100);
  assert.deepEqual(query.sceneTags, ['narration_knowledge']);

  const paged = toMossVoiceQuery(
    { ...DEFAULT_MOSS_VOICE_FILTER, gender: 'male', style: 'calm', keyword: 'warm' },
    'cursor-2'
  );
  assert.equal(paged.gender, 'male');
  assert.deepEqual(paged.styleTags, ['calm']);
  assert.equal(paged.keyword, 'warm');
  assert.equal(paged.after, 'cursor-2');
});

test('an exact voice ID bypasses the other filters', () => {
  const id = '94aa4989-c7e9-5007-ae42-ab401823e6c9';
  assert.equal(isMossVoiceId(id), true);
  assert.equal(isMossVoiceId('not-an-id'), false);
  const query = toMossVoiceQuery({ ...DEFAULT_MOSS_VOICE_FILTER, keyword: id });
  assert.equal(query.keyword, id);
  assert.equal(query.sceneTags, undefined);
  assert.equal(query.accent, undefined);
});

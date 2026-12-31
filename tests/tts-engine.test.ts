// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { afterEach, test } from 'vitest';
import assert from 'node:assert/strict';
import {
  SpeechEngine,
  clampSpeechRate,
  describeSpeechError,
  mapSpeechErrorCode,
} from '../src/lib/tts/engine.ts';

class FakeSynth {
  spoken = [];
  cancelled = 0;
  resumed = 0;
  prefetched = [];
  buffersAudio = false;
  current = null;

  speak(utterance) {
    this.spoken.push(utterance);
    this.current = utterance;
  }
  cancel() {
    this.cancelled += 1;
    this.current = null;
  }
  resume() {
    this.resumed += 1;
  }
  getVoices() {
    return [];
  }
  prefetch(utterances) {
    this.prefetched.push(...utterances);
  }
  end() {
    const u = this.current;
    this.current = null;
    u?.onend?.();
  }
  error(code) {
    const u = this.current;
    this.current = null;
    u?.onerror?.(code);
  }
  start() {
    this.current?.onstart?.();
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

const segments = [
  { kind: 'block', blockIndex: 0, text: 'First sentence.', isStart: true },
  { kind: 'block', blockIndex: 0, text: 'Second sentence.', isStart: false },
  { kind: 'block', blockIndex: 1, text: 'Next block.', isStart: true },
];

const engines = [];

afterEach(() => {
  for (const engine of engines.splice(0)) engine.dispose();
});

function makeEngine(synth, options = {}) {
  const events = { status: [], segments: [], errors: [], buffering: [], ended: 0 };
  const engine = new SpeechEngine({
    synth,
    heartbeatMs: 60,
    onStatusChange: (s) => events.status.push(s),
    onSegmentChange: (s) => events.segments.push(s),
    onQueueEnd: () => {
      events.ended += 1;
    },
    onError: (e) => events.errors.push(e),
    onBufferingChange: (b) => events.buffering.push(b),
    ...options,
  });
  engines.push(engine);
  return { engine, events };
}

test('clampSpeechRate and error mapping', () => {
  assert.equal(clampSpeechRate(0.1), 0.5);
  assert.equal(clampSpeechRate(9), 2);
  assert.equal(clampSpeechRate(Number.NaN), 1);
  assert.equal(mapSpeechErrorCode('moss-credits'), 'moss-credits');
  assert.equal(mapSpeechErrorCode('something-else'), 'unknown');
  assert.match(describeSpeechError('moss-key-missing'), /MOSS API key/);
});

test('plays segments in order and ends the queue', async () => {
  const synth = new FakeSynth();
  const { engine, events } = makeEngine(synth);
  engine.load(segments);
  engine.play();
  assert.equal(engine.getStatus(), 'playing');
  await tick();
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].text, 'First sentence.');
  synth.end();
  await tick();
  assert.equal(synth.spoken[1].text, 'Second sentence.');
  synth.end();
  await tick();
  assert.equal(synth.spoken[2].text, 'Next block.');
  synth.end();
  assert.equal(engine.getStatus(), 'idle');
  assert.equal(events.ended, 1);
});

test('stop cancels and ignores a late end from the cancelled utterance', async () => {
  const synth = new FakeSynth();
  const { engine, events } = makeEngine(synth);
  engine.load(segments);
  engine.play();
  await tick();
  const stale = synth.spoken[0];
  engine.stop();
  stale.onend?.();
  await tick();
  assert.equal(synth.spoken.length, 1);
  assert.equal(engine.getStatus(), 'idle');
  assert.equal(events.ended, 0);
});

test('pause keeps the segment and resume re-speaks it', async () => {
  const synth = new FakeSynth();
  const { engine } = makeEngine(synth);
  engine.load(segments);
  engine.play();
  await tick();
  synth.end();
  await tick();
  engine.pause();
  assert.equal(engine.getStatus(), 'paused');
  assert.equal(engine.getSegment()?.text, 'Second sentence.');
  engine.resume();
  await tick();
  assert.equal(synth.spoken.length, 3);
  assert.equal(synth.spoken[2].text, 'Second sentence.');
});

test('nextBlock and previousBlock jump between block starts', async () => {
  const synth = new FakeSynth();
  const { engine } = makeEngine(synth);
  engine.load(segments);
  engine.play();
  await tick();
  engine.nextBlock();
  await tick();
  assert.equal(synth.spoken.at(-1).text, 'Next block.');
  engine.previousBlock();
  await tick();
  assert.equal(synth.spoken.at(-1).text, 'First sentence.');
});

test('previousBlock from mid-block restarts the current block', async () => {
  const synth = new FakeSynth();
  const { engine } = makeEngine(synth);
  engine.load(segments);
  engine.play(1);
  await tick();
  assert.equal(synth.spoken.at(-1).text, 'Second sentence.');
  engine.previousBlock();
  await tick();
  assert.equal(synth.spoken.at(-1).text, 'First sentence.');
});

test('errors are mapped and stop playback; interrupted and canceled are ignored', async () => {
  const synth = new FakeSynth();
  const { engine, events } = makeEngine(synth);
  engine.load(segments);
  engine.play();
  await tick();
  synth.error('interrupted');
  assert.equal(events.errors.length, 0);
  assert.equal(engine.getStatus(), 'idle');

  engine.play();
  await tick();
  synth.error('synthesis-failed');
  assert.equal(events.errors.length, 1);
  assert.equal(events.errors[0].code, 'synthesis-failed');
  assert.equal(engine.getStatus(), 'idle');
});

test('rate and voice are applied to utterances and restart the current segment', async () => {
  const synth = new FakeSynth();
  const { engine } = makeEngine(synth);
  const voice = { voiceURI: 'v1', name: 'V', lang: 'en-GB', localService: true, default: false };
  engine.load(segments);
  engine.setRate(1.5);
  engine.setVoice(voice);
  engine.play();
  await tick();
  assert.equal(synth.spoken[0].rate, 1.5);
  assert.equal(synth.spoken[0].voice?.voiceURI, 'v1');
  assert.equal(synth.spoken[0].lang, 'en-GB');

  engine.setRate(0.5);
  await tick();
  assert.equal(synth.spoken.at(-1).rate, 0.5);
  assert.equal(synth.spoken.at(-1).text, 'First sentence.');
});

test('prefetch receives every remaining descriptor once playback starts', async () => {
  const synth = new FakeSynth();
  const { engine } = makeEngine(synth);
  engine.load(segments);
  engine.play();
  await tick();
  assert.deepEqual(synth.prefetched, []);
  synth.start();
  assert.deepEqual(
    synth.prefetched.map((u) => u.text),
    ['Second sentence.', 'Next block.']
  );
  synth.end();
  await tick();
  synth.start();
  assert.equal(synth.prefetched.length, 2);
});

test('buffering is reported for network engines until onstart', async () => {
  const synth = new FakeSynth();
  synth.buffersAudio = true;
  const { engine, events } = makeEngine(synth);
  engine.load(segments);
  engine.play();
  await tick();
  assert.equal(engine.isBuffering(), true);
  synth.start();
  assert.equal(engine.isBuffering(), false);
  assert.deepEqual(events.buffering, [true, false]);
});

test('dispose cancels speech and ignores later calls', async () => {
  const synth = new FakeSynth();
  const { engine } = makeEngine(synth);
  engine.load(segments);
  engine.play();
  await tick();
  engine.dispose();
  const count = synth.spoken.length;
  engine.play();
  await tick();
  assert.equal(synth.spoken.length, count);
  assert.equal(engine.getStatus(), 'idle');
});

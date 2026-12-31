import type { SpeechVoiceLike } from '../engine.ts';
import type { MossVoice } from './client.ts';
import { DEFAULT_MOSS_VOICE_ID } from './settings.ts';

export interface MossVoiceOption {
  uri: string;
  label: string;
  lang: string;
}

function isEnglish(voice: MossVoice): boolean {
  return voice.language.toLowerCase().startsWith('en');
}

export function sortMossVoices(
  voices: readonly MossVoice[],
  defaultVoiceId: string = DEFAULT_MOSS_VOICE_ID
): MossVoice[] {
  const seen = new Set<string>();
  const unique: MossVoice[] = [];
  for (const voice of voices) {
    if (seen.has(voice.id)) continue;
    seen.add(voice.id);
    unique.push(voice);
  }
  return unique.sort((a, b) => {
    const defaultRank =
      Number(defaultVoiceId === '' || a.id !== defaultVoiceId) -
      Number(defaultVoiceId === '' || b.id !== defaultVoiceId);
    if (defaultRank !== 0) return defaultRank;
    const english = Number(!isEnglish(a)) - Number(!isEnglish(b));
    if (english !== 0) return english;
    return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}

export function pickMossVoice(
  voices: readonly MossVoice[],
  savedId: string | null,
  defaultVoiceId: string = DEFAULT_MOSS_VOICE_ID
): MossVoice | null {
  if (savedId) {
    const saved = voices.find((voice) => voice.id === savedId);
    if (saved) return saved;
  }
  if (defaultVoiceId) {
    const preferred = voices.find((voice) => voice.id === defaultVoiceId);
    if (preferred) return preferred;
  }
  const english = voices.find(isEnglish);
  return english ?? voices[0] ?? null;
}

export function describeMossVoice(voice: MossVoice): string {
  const parts: string[] = [];
  if (voice.language) parts.push(voice.language);
  if (voice.accent) parts.push(voice.accent);
  if (voice.gender) parts.push(voice.gender);
  if (voice.ageRange) parts.push(voice.ageRange);
  if (voice.tone) parts.push(voice.tone);
  const detail = parts.length > 0 ? ` (${parts.join(', ')})` : '';
  return `${voice.name}${detail}`;
}

export function mossVoiceToSpeechVoice(
  voice: MossVoice,
  defaultVoiceId: string = DEFAULT_MOSS_VOICE_ID
): SpeechVoiceLike {
  return {
    voiceURI: voice.id,
    name: voice.name,
    lang: voice.language || 'en-US',
    localService: false,
    default: defaultVoiceId !== '' && voice.id === defaultVoiceId,
  };
}

export function toMossVoiceOptions(
  voices: readonly MossVoice[],
  defaultVoiceId: string = DEFAULT_MOSS_VOICE_ID
): MossVoiceOption[] {
  return sortMossVoices(voices, defaultVoiceId).map((voice) => ({
    uri: voice.id,
    label: describeMossVoice(voice),
    lang: voice.language || 'en-US',
  }));
}

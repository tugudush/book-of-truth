export interface VoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

export function isEnglishVoice(voice: VoiceLike): boolean {
  return voice.lang.toLowerCase().startsWith('en');
}

export function sortVoices<T extends VoiceLike>(voices: readonly T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const voice of voices) {
    if (seen.has(voice.voiceURI)) continue;
    seen.add(voice.voiceURI);
    unique.push(voice);
  }
  return unique.sort((a, b) => {
    const english = Number(!isEnglishVoice(a)) - Number(!isEnglishVoice(b));
    if (english !== 0) return english;
    const local = Number(!a.localService) - Number(!b.localService);
    if (local !== 0) return local;
    return a.name.localeCompare(b.name) || a.lang.localeCompare(b.lang);
  });
}

export function pickVoice<T extends VoiceLike>(
  voices: readonly T[],
  preferredUri: string | null
): T | null {
  if (preferredUri) {
    const preferred = voices.find((voice) => voice.voiceURI === preferredUri);
    if (preferred) return preferred;
  }
  const english = voices.filter(isEnglishVoice);
  const localDefault = english.find((voice) => voice.localService && voice.default);
  if (localDefault) return localDefault;
  const local = english.find((voice) => voice.localService);
  if (local) return local;
  return english[0] ?? null;
}

export function describeVoice(voice: VoiceLike): string {
  const network = voice.localService ? '' : ', network';
  return `${voice.name} (${voice.lang}${network})`;
}

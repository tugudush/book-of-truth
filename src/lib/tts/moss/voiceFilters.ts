import type { MossVoiceQuery } from './client.ts';

export interface MossVoiceFilterOption {
  key: string;
  label: string;
}

export interface MossVoiceFilter {
  accent: string | null;
  gender: string | null;
  ageRange: string | null;
  scene: string | null;
  style: string | null;
  keyword: string;
}

/** English voices only; the archive text is English. */
export const MOSS_VOICE_LANGUAGE = 'en-US';

/** 150 fails upstream with a 502, so pages are capped at 100. */
export const MOSS_VOICE_PAGE_SIZE = 100;

export const MOSS_VOICE_ACCENTS: readonly MossVoiceFilterOption[] = [
  { key: 'american', label: 'American' },
  { key: 'british', label: 'British' },
  { key: 'indian-english', label: 'Indian English' },
  { key: 'australian-english', label: 'Australian English' },
  { key: 'nordic-english', label: 'Nordic English' },
  { key: 'chinese-english', label: 'Chinese English' },
  { key: 'french', label: 'French' },
];

export const MOSS_VOICE_GENDERS: readonly MossVoiceFilterOption[] = [
  { key: 'female', label: 'Female' },
  { key: 'male', label: 'Male' },
  { key: 'neutral', label: 'Neutral' },
];

export const MOSS_VOICE_AGE_RANGES: readonly MossVoiceFilterOption[] = [
  { key: 'adult', label: 'Adult' },
  { key: 'middle', label: 'Middle-aged' },
  { key: 'elder', label: 'Elder' },
  { key: 'juvenile', label: 'Juvenile' },
  { key: 'child', label: 'Child' },
];

export const MOSS_VOICE_SCENES: readonly MossVoiceFilterOption[] = [
  { key: 'narration_knowledge', label: 'Narration and explanation' },
  { key: 'documentary', label: 'Documentary' },
  { key: 'narration', label: 'Narration' },
  { key: 'natural_speech', label: 'Natural conversation' },
  { key: 'dialogue_broadcast', label: 'Character dialogue and broadcasting' },
  { key: 'short_content_marketing', label: 'Short content and marketing' },
  { key: 'podcast', label: 'Podcast' },
  { key: 'people', label: 'People' },
  { key: 'film_tv', label: 'Film & TV' },
  { key: 'social_media', label: 'Social Media' },
  { key: 'live_stream', label: 'Livestream' },
  { key: 'character_dubbing', label: 'Character Dubbing' },
  { key: 'game', label: 'Game' },
  { key: 'advertising', label: 'Advertising' },
  { key: 'entertainment', label: 'Entertainment' },
  { key: 'sports', label: 'Sports' },
  { key: 'customer_service', label: 'Customer Service' },
  { key: 'digital_human', label: 'Digital Human' },
  { key: 'education', label: 'Education' },
  { key: 'film_tv_commentary', label: 'Film & TV Commentary' },
  { key: 'anime', label: 'Anime' },
  { key: 'trending_play', label: 'Trending Play' },
];

export const MOSS_VOICE_STYLES: readonly MossVoiceFilterOption[] = [
  { key: 'calm', label: 'Calm' },
  { key: 'warm', label: 'Warm and friendly' },
  { key: 'professional', label: 'Professional' },
  { key: 'natural', label: 'Natural' },
  { key: 'casual', label: 'Natural and casual' },
  { key: 'gentle', label: 'Gentle' },
  { key: 'confident', label: 'Confident and powerful' },
  { key: 'magnetic', label: 'Magnetic' },
  { key: 'bright', label: 'Bright' },
  { key: 'brisk', label: 'Brisk' },
  { key: 'upbeat', label: 'Bright and lively' },
  { key: 'lively', label: 'Lively' },
  { key: 'playful', label: 'Playful' },
  { key: 'intimate', label: 'Intimate and conversational' },
  { key: 'mysterious', label: 'Mysterious' },
  { key: 'aloof', label: 'Aloof' },
  { key: 'youthful', label: 'Youthful' },
  { key: 'sweet', label: 'Sweet' },
  { key: 'cute', label: 'Cute' },
  { key: 'funny', label: 'Funny' },
  { key: 'passionate', label: 'Passionate' },
];

/** Narration voices first; the rest of the library is one filter away. */
export const DEFAULT_MOSS_VOICE_FILTER: MossVoiceFilter = {
  accent: null,
  gender: null,
  ageRange: null,
  scene: 'narration_knowledge',
  style: null,
  keyword: '',
};

export function isDefaultMossVoiceFilter(filter: MossVoiceFilter): boolean {
  return (
    filter.accent === DEFAULT_MOSS_VOICE_FILTER.accent &&
    filter.gender === DEFAULT_MOSS_VOICE_FILTER.gender &&
    filter.ageRange === DEFAULT_MOSS_VOICE_FILTER.ageRange &&
    filter.scene === DEFAULT_MOSS_VOICE_FILTER.scene &&
    filter.style === DEFAULT_MOSS_VOICE_FILTER.style &&
    filter.keyword.trim() === DEFAULT_MOSS_VOICE_FILTER.keyword
  );
}

const MOSS_VOICE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isMossVoiceId(value: string): boolean {
  return MOSS_VOICE_ID_PATTERN.test(value.trim());
}

/**
 * Filters combine as AND across dimensions. Scene and style stay
 * single-valued because the upstream meaning of repeated tags is undocumented.
 * An exact voice ID is a "find this voice" request, so the other filters are
 * dropped rather than hiding the voice the reader asked for.
 */
export function toMossVoiceQuery(filter: MossVoiceFilter, after?: string | null): MossVoiceQuery {
  const keyword = filter.keyword.trim();
  if (isMossVoiceId(keyword)) {
    return {
      language: MOSS_VOICE_LANGUAGE,
      limit: MOSS_VOICE_PAGE_SIZE,
      keyword,
      ...(after ? { after } : {}),
    };
  }
  return {
    language: MOSS_VOICE_LANGUAGE,
    limit: MOSS_VOICE_PAGE_SIZE,
    ...(filter.accent ? { accent: filter.accent } : {}),
    ...(filter.gender ? { gender: filter.gender } : {}),
    ...(filter.ageRange ? { ageRange: filter.ageRange } : {}),
    ...(filter.scene ? { sceneTags: [filter.scene] } : {}),
    ...(filter.style ? { styleTags: [filter.style] } : {}),
    ...(keyword ? { keyword } : {}),
    ...(after ? { after } : {}),
  };
}

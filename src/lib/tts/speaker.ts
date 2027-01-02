import { normalizeSpeechText } from './text.ts';

export type MessageSender = 'jesus' | 'mary';

export interface SpeakerBlockLike {
  text: string;
  lead?: string;
}

function matchSignatureLine(text: string): MessageSender | null {
  const line = normalizeSpeechText(text)
    .toLowerCase()
    .replace(/^["'“*•—–\s]+/, '')
    .replace(/["'”*.…\s]+$/, '');
  if (!line || line.length > 110) return null;
  if (
    line.length <= 90 &&
    (/^(?:your\s+(?:beloved\s+|loving\s+|heavenly\s+|blessed\s+|dear\s+|precious\s+)*mother\b|mother\s+of\s+(?:salvation|god|peace|mercy)\b)/.test(
      line
    ) ||
      /\bour\s+lady\s+of\s+(?:the\s+roses|mount\s+carmel|fatima|guadalupe|lourdes|mercy|peace)\b/.test(
        line
      ))
  ) {
    return 'mary';
  }
  if (
    line === 'jesus' ||
    (line.length <= 100 &&
      /^(?:(?:your|yours|my)\s+[^.!?]{0,70}\b(?:jesus|saviour|savior|christ jesus)\b|jesus\s+christ\b|i\s+am\s+jesus\b|saviour\s+of\s+(?:all\s+)?mankind\b|redeemer\s+of\s+mankind\b)/.test(
        line
      ))
  ) {
    return 'jesus';
  }
  return null;
}

function candidateLines(blocks: readonly SpeakerBlockLike[]): string[] {
  const lines: string[] = [];
  let visited = 0;
  for (let i = blocks.length - 1; i >= 0 && visited < 4 && lines.length < 8; i -= 1) {
    const raw = normalizeSpeechText(blocks[i]?.text ?? '');
    if (!raw) continue;
    visited += 1;
    if (i === blocks.length - 1 && raw.length > 120) {
      // A single line break can keep the sign-off inside the final paragraph.
      const trailing = /[^.!?]{1,120}$/.exec(raw)?.[0];
      lines.push(trailing ?? raw.slice(-120));
      continue;
    }
    if (raw.length > 130) return lines;
    lines.push(raw);
    const lastSentence = /[^.!?]{1,110}$/.exec(raw)?.[0]?.trim();
    if (lastSentence && lastSentence !== raw) lines.push(lastSentence);
  }
  return lines.slice(0, 8);
}

/**
 * Identifies who a message is from from its closing signature ("Your Jesus",
 * "Your beloved Mother" / "Mother of Salvation" etc.) or, for Mary, her title
 * prefix. Other sign-offs (e.g. God the Father) return `null` so the caller can
 * fall back to its default voice.
 */
export function detectMessageSender(blocks: readonly SpeakerBlockLike[]): MessageSender | null {
  const lead = blocks[0]?.lead ?? '';
  if (/^\s*(?:mother of (?:salvation|god)|virgin mary)\b/i.test(lead)) return 'mary';
  for (const line of candidateLines(blocks)) {
    const sender = matchSignatureLine(line);
    if (sender) return sender;
  }
  return null;
}

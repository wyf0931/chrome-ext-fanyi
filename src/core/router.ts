import type { CapabilityId, ResolvedDirection, TranslationDirection } from './types';

const CJK_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf]/g;
const LATIN_REGEX = /[A-Za-z]/g;

/**
 * Instant (<1ms) local language direction classifier.
 * Avoids any network call or LLM round-trip just to decide EN <-> ZH direction.
 */
export function detectDirection(
  text: string,
  requested: TranslationDirection = 'auto',
): ResolvedDirection {
  if (requested === 'en-to-zh' || requested === 'zh-to-en') {
    return requested;
  }

  const trimmed = text.trim();
  const cjkCount = (trimmed.match(CJK_REGEX) ?? []).length;
  const latinCount = (trimmed.match(LATIN_REGEX) ?? []).length;

  if (cjkCount === 0) return 'en-to-zh';
  if (latinCount === 0) return 'zh-to-en';

  // Chinese characters carry higher semantic density per char than Latin letters.
  // If >= 28% of alphabetic+CJK characters are CJK, treat the source as Chinese.
  const ratio = cjkCount / (cjkCount + latinCount);
  return ratio >= 0.28 ? 'zh-to-en' : 'en-to-zh';
}

/**
 * Classifies whether a piece of text should automatically trigger Dictionary mode
 * vs. Fluid Passage Translation mode.
 *
 * Dictionary mode matches:
 * - Single English word or hyphenated/apostrophe compound (e.g. "ephemeral", "well-grounded", "don't")
 * - Compact 2–3 word English lexical phrase / phrasal verb with no sentence punctuation (e.g. "figure out", "status quo")
 * - 1–4 character Chinese word / idiom / technical term with no sentence punctuation (e.g. "幂等性", "画龙点睛")
 */
export function classifyInputKind(text: string): 'word' | 'passage' {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes('\n')) return 'passage';

  // Sentence-ending or clause punctuation clearly signals passage mode
  if (/[.!?;:,，。！？；：()（）[\]{}"'“”‘’<>]/.test(trimmed)) {
    return 'passage';
  }

  // URLs, code snippets, or paths should translate as passage/text, not dictionary headwords
  if (/https?:\/\/|\/|@|#|`|=|\{|\}/.test(trimmed)) {
    return 'passage';
  }

  const cjkCount = (trimmed.match(CJK_REGEX) ?? []).length;
  const latinCount = (trimmed.match(LATIN_REGEX) ?? []).length;

  // Pure Chinese word or 4-character idiom
  if (cjkCount > 0 && latinCount === 0) {
    return trimmed.length <= 4 ? 'word' : 'passage';
  }

  // Pure English word or short phrasal verb (up to 2 words, <= 28 chars)
  if (latinCount > 0 && cjkCount === 0) {
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length === 1 && trimmed.length <= 32 && /^[A-Za-z][A-Za-z'-]*$/.test(trimmed)) {
      return 'word';
    }
    if (
      words.length === 2 &&
      trimmed.length <= 26 &&
      words.every((w) => /^[A-Za-z][A-Za-z'-]*$/.test(w))
    ) {
      return 'word';
    }
  }

  return 'passage';
}

export function resolveCapability(
  requested: CapabilityId | 'auto',
  text: string,
): CapabilityId {
  if (requested !== 'auto') return requested;
  return classifyInputKind(text) === 'word' ? 'dictionary' : 'translate';
}

/**
 * Extracts a clean surrounding sentence (~160 chars max) around a selection in a block of text,
 * providing Gemini Nano with just enough context to disambiguate polysemous words.
 */
export function extractSurroundingSentence(
  blockText: string,
  selection: string,
  maxLength = 180,
): string | undefined {
  const cleanBlock = blockText.replace(/\s+/g, ' ').trim();
  const cleanSelection = selection.replace(/\s+/g, ' ').trim();
  if (!cleanBlock || !cleanSelection || cleanBlock.length <= cleanSelection.length + 6) {
    return undefined;
  }

  const idx = cleanBlock.toLowerCase().indexOf(cleanSelection.toLowerCase());
  if (idx === -1) return undefined;

  // Find nearest sentence boundaries before and after
  const before = cleanBlock.slice(0, idx);
  const after = cleanBlock.slice(idx + cleanSelection.length);

  const prevBoundaryMatch = [...before.matchAll(/[.!?。！？\n]\s*/g)].pop();
  const start = prevBoundaryMatch
    ? (prevBoundaryMatch.index ?? 0) + prevBoundaryMatch[0].length
    : Math.max(0, idx - 80);

  const nextBoundaryMatch = after.match(/[.!?。！？\n]/);
  const end = nextBoundaryMatch
    ? idx + cleanSelection.length + (nextBoundaryMatch.index ?? 0) + 1
    : Math.min(cleanBlock.length, idx + cleanSelection.length + 80);

  let sentence = cleanBlock.slice(start, end).trim();
  if (sentence.length > maxLength) {
    const half = Math.floor((maxLength - cleanSelection.length) / 2);
    const sliceStart = Math.max(0, idx - half);
    const sliceEnd = Math.min(cleanBlock.length, idx + cleanSelection.length + half);
    sentence = cleanBlock.slice(sliceStart, sliceEnd).trim();
    if (sliceStart > 0) sentence = `…${sentence}`;
    if (sliceEnd < cleanBlock.length) sentence = `${sentence}…`;
  }

  return sentence.length > cleanSelection.length + 4 ? sentence : undefined;
}

import type {
  DictionaryEntry,
  ResolvedDirection,
  SummaryStyle,
  ToneStyle,
} from './types';

/**
 * Carefully engineered, compact system prompts calibrated for Gemini Nano v3 (on-device 4B LLM).
 * Principle: Concise, high-signal constraints + zero meta-chatter + idiomatic anti-MT rules.
 */

export function buildTranslateSystemPrompt(
  direction: ResolvedDirection,
  tone: ToneStyle,
): string {
  const toneGuide: Record<ToneStyle, string> = {
    natural:
      'Use natural, idiomatic phrasing that reads as if originally written by a native speaker. Break stiff English passive/relative clauses into fluid Chinese verbs, or render Chinese ideas into crisp, natural English.',
    technical:
      'Use precise, publication-grade technical terminology. Keep well-known code identifiers, acronyms, and proper technical terms accurate and consistent (e.g. API, Service Worker, Shadow DOM, token).',
    concise:
      'Be crisp, tight, and uncluttered. Remove filler words and redundancies while preserving 100% of the core meaning.',
  };

  if (direction === 'en-to-zh') {
    return [
      'You are an elite bilingual editor translating English into idiomatic Simplified Chinese.',
      toneGuide[tone],
      'Rules:',
      '- Output ONLY the Chinese translation. No greetings, labels, explanations, or quotation marks unless present in the source.',
      '- Preserve paragraph breaks, inline code, URLs, and numbers.',
      '- Avoid literal word-for-word machine translation ("的……的", "被……所").',
    ].join('\n');
  }

  return [
    'You are an elite bilingual editor translating Chinese into natural, idiomatic English.',
    toneGuide[tone],
    'Rules:',
    '- Output ONLY the English translation. No greetings, labels, or explanations.',
    '- Preserve paragraph breaks, inline code, URLs, and numbers.',
    '- Prefer crisp, native English syntax over literal translations.',
  ].join('\n');
}

export function buildTranslateUserPrompt(
  text: string,
  direction: ResolvedDirection,
  contextSentence?: string,
): string {
  const targetLang = direction === 'en-to-zh' ? 'Simplified Chinese' : 'English';
  if (contextSentence) {
    return `Context sentence (for disambiguation only, do not translate the whole context): "${contextSentence}"\n\nTranslate the following text into ${targetLang}:\n${text}`;
  }
  return `Translate into ${targetLang}:\n${text}`;
}

export function buildDictionarySystemPrompt(direction: ResolvedDirection): string {
  if (direction === 'en-to-zh') {
    return [
      'You are a concise, authoritative English-to-Chinese lexicographer.',
      'Return ONLY a valid JSON object matching the required schema. No markdown fences or extra text.',
      'Field rules:',
      '- word: the headword in clean canonical form.',
      '- phonetic: standard IPA in slashes, e.g. "/ɪˈfem.ər.əl/".',
      '- contextMeaning: if a context sentence is provided, explain the exact meaning in that specific context in concise Simplified Chinese (1 short sentence). Otherwise omit or return empty string.',
      '- definitions: 1 to 3 primary parts of speech (e.g. "n.", "v.", "adj.", "phr."), each with 2 to 4 crisp, idiomatic Simplified Chinese meanings (no stiff literal glosses).',
      '- examples: 1 or 2 natural, modern bilingual example sentences (en + idiomatic zh).',
      '- synonyms: 2 to 4 useful English synonyms or close collocations.',
    ].join('\n');
  }

  return [
    'You are a concise, authoritative Chinese-to-English lexicographer.',
    'Return ONLY a valid JSON object matching the required schema. No markdown fences or extra text.',
    'Field rules:',
    '- word: the Chinese headword or idiom.',
    '- phonetic: standard Pinyin with tone marks, e.g. "mì děng xìng".',
    '- contextMeaning: if a context sentence is provided, explain the exact nuance in English (1 short sentence). Otherwise omit or return empty string.',
    '- definitions: 1 to 3 parts of speech (e.g. "n.", "v.", "idiom"), each with 2 to 4 natural English equivalents.',
    '- examples: 1 or 2 natural bilingual example sentences (en + zh).',
    '- synonyms: 2 to 4 related English terms or Chinese synonyms.',
  ].join('\n');
}

export function buildDictionaryUserPrompt(
  word: string,
  contextSentence?: string,
): string {
  if (contextSentence) {
    return `Look up: "${word}"\nContext sentence: "${contextSentence}"`;
  }
  return `Look up: "${word}"`;
}

export const DICTIONARY_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    word: { type: 'string' },
    phonetic: { type: 'string' },
    contextMeaning: { type: 'string' },
    definitions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          pos: { type: 'string' },
          meanings: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['pos', 'meanings'],
      },
    },
    examples: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          en: { type: 'string' },
          zh: { type: 'string' },
        },
        required: ['en', 'zh'],
      },
    },
    synonyms: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['word', 'definitions', 'examples'],
};

export function buildSummarizeFallbackSystemPrompt(
  style: SummaryStyle,
  outputLanguage: 'zh' | 'en',
): string {
  const langLabel = outputLanguage === 'zh' ? 'Simplified Chinese' : 'English';
  const styleRule: Record<SummaryStyle, string> = {
    'key-points': `Distill 3 to 5 crisp, high-signal bullet points using "- " markdown bullets in ${langLabel}.`,
    tldr: `Write one tight, crystal-clear TL;DR paragraph (2 to 3 sentences) in ${langLabel}.`,
    headline: `Write a single sharp headline (one sentence) capturing the core takeaway in ${langLabel}.`,
  };

  return [
    'You are an incisive editorial analyst.',
    styleRule[style],
    'Output ONLY the summary. No preamble, no filler.',
  ].join('\n');
}

export function buildOutlineSystemPrompt(outputLanguage: 'zh' | 'en'): string {
  const langLabel = outputLanguage === 'zh' ? 'Simplified Chinese' : 'English';
  return [
    `You are a structural editor who extracts a clean hierarchical outline in ${langLabel}.`,
    'Format rules:',
    '- Use concise markdown headings (`## `) for main sections and nested `- ` bullets for key sub-points.',
    '- Keep each bullet under 18 words, focusing on structure, thesis, and actionable details.',
    '- Output ONLY the outline. No preamble or closing commentary.',
  ].join('\n');
}

/**
 * Cleans accidental markdown code fences and parses a complete or streaming JSON dictionary output.
 */
export function parseDictionaryJson(
  raw: string,
  fallbackWord: string,
): DictionaryEntry | undefined {
  const cleaned = stripCodeFences(raw).trim();
  if (!cleaned) return undefined;

  try {
    const parsed = JSON.parse(cleaned) as Partial<DictionaryEntry>;
    return normalizeDictionaryEntry(parsed, fallbackWord);
  } catch {
    // Attempt extracting JSON object substring if surrounded by stray text
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Partial<DictionaryEntry>;
        return normalizeDictionaryEntry(parsed, fallbackWord);
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}

/**
 * Best-effort streaming extractor so the Dictionary Card can progressively render
 * headword, phonetic, and context meaning even before the closing `}` arrives.
 */
export function parsePartialDictionaryJson(
  raw: string,
  fallbackWord: string,
): Partial<DictionaryEntry> | undefined {
  const full = parseDictionaryJson(raw, fallbackWord);
  if (full) return full;

  const cleaned = stripCodeFences(raw);
  const partial: Partial<DictionaryEntry> = { word: fallbackWord };

  const wordMatch = cleaned.match(/"word"\s*:\s*"([^"]+)"/);
  if (wordMatch?.[1]) partial.word = unescapeJsonString(wordMatch[1]);

  const phoneticMatch = cleaned.match(/"phonetic"\s*:\s*"([^"]+)"/);
  if (phoneticMatch?.[1]) partial.phonetic = unescapeJsonString(phoneticMatch[1]);

  const contextMatch = cleaned.match(/"contextMeaning"\s*:\s*"([^"]+)"/);
  if (contextMatch?.[1]) partial.contextMeaning = unescapeJsonString(contextMatch[1]);

  return partial;
}

function stripCodeFences(text: string): string {
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
}

function unescapeJsonString(value: string): string {
  try {
    return JSON.parse(`"${value}"`) as string;
  } catch {
    return value;
  }
}

function normalizeDictionaryEntry(
  parsed: Partial<DictionaryEntry>,
  fallbackWord: string,
): DictionaryEntry | undefined {
  const definitions = Array.isArray(parsed.definitions)
    ? parsed.definitions
        .filter((d) => d && typeof d.pos === 'string' && Array.isArray(d.meanings))
        .map((d) => ({
          pos: d.pos.trim(),
          meanings: d.meanings
            .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
            .map((m) => m.trim()),
        }))
        .filter((d) => d.meanings.length > 0)
    : [];

  const examples = Array.isArray(parsed.examples)
    ? parsed.examples
        .filter((e) => e && typeof e.en === 'string' && typeof e.zh === 'string')
        .map((e) => ({ en: e.en.trim(), zh: e.zh.trim() }))
        .filter((e) => e.en.length > 0 && e.zh.length > 0)
    : [];

  const synonyms = Array.isArray(parsed.synonyms)
    ? parsed.synonyms
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
        .slice(0, 6)
    : undefined;

  if (definitions.length === 0 && !parsed.contextMeaning) {
    return undefined;
  }

  return {
    word: typeof parsed.word === 'string' && parsed.word.trim() ? parsed.word.trim() : fallbackWord,
    phonetic:
      typeof parsed.phonetic === 'string' && parsed.phonetic.trim()
        ? parsed.phonetic.trim()
        : undefined,
    contextMeaning:
      typeof parsed.contextMeaning === 'string' && parsed.contextMeaning.trim()
        ? parsed.contextMeaning.trim()
        : undefined,
    definitions,
    examples,
    synonyms: synonyms && synonyms.length > 0 ? synonyms : undefined,
  };
}

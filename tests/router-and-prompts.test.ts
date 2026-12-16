import { describe, expect, it } from 'vitest';
import { mergeStreamChunk, normalizeAvailability } from '../src/core/ai/runtime';
import { parseDictionaryJson, parsePartialDictionaryJson } from '../src/core/prompts';
import {
  classifyInputKind,
  detectDirection,
  extractSurroundingSentence,
  resolveCapability,
} from '../src/core/router';

describe('Smart local router', () => {
  it('detects EN vs ZH translation direction accurately', () => {
    expect(detectDirection('Premature optimization is the root of all evil.')).toBe('en-to-zh');
    expect(detectDirection('过早优化是万恶之源')).toBe('zh-to-en');
    expect(detectDirection('使用 Chrome 内置 Gemini Nano 模型进行翻译')).toBe('zh-to-en');
    expect(detectDirection('Shadow DOM isolates extension styles completely')).toBe('en-to-zh');
    // Explicit override always wins
    expect(detectDirection('你好世界', 'en-to-zh')).toBe('en-to-zh');
  });

  it('classifies single words, short phrasal verbs, and Chinese idioms into dictionary mode', () => {
    expect(classifyInputKind('ephemeral')).toBe('word');
    expect(classifyInputKind('well-grounded')).toBe('word');
    expect(classifyInputKind('figure out')).toBe('word');
    expect(classifyInputKind('幂等性')).toBe('word');
    expect(classifyInputKind('画龙点睛')).toBe('word');
  });

  it('classifies sentences, paragraphs, URLs, and code into passage mode', () => {
    expect(classifyInputKind('This is a full sentence.')).toBe('passage');
    expect(classifyInputKind('如何避免翻译中的机翻味')).toBe('passage');
    expect(classifyInputKind('https://developer.chrome.com/docs/ai')).toBe('passage');
    expect(classifyInputKind('const x = 1')).toBe('passage');
    expect(classifyInputKind('line one\nline two')).toBe('passage');
  });

  it('routes auto capability cleanly and preserves explicit capability overrides', () => {
    expect(resolveCapability('auto', 'idempotent')).toBe('dictionary');
    expect(resolveCapability('auto', 'Build world-class tools with care.')).toBe('translate');
    expect(resolveCapability('summarize', 'ephemeral')).toBe('summarize');
    expect(resolveCapability('outline', 'ephemeral')).toBe('outline');
  });

  it('extracts clean surrounding sentence context for webpage disambiguation', () => {
    const paragraph =
      'React renders components cleanly. Redux relies on dispatch to send actions to the store. Everything stays predictable.';
    const ctx = extractSurroundingSentence(paragraph, 'dispatch');
    expect(ctx).toBe('Redux relies on dispatch to send actions to the store.');
  });
});

describe('Prompt & JSON dictionary parsing', () => {
  it('parses fenced or clean dictionary JSON output', () => {
    const raw = `\`\`\`json
    {
      "word": "ephemeral",
      "phonetic": "/ɪˈfem.ər.əl/",
      "contextMeaning": "短暂的、临时性的",
      "definitions": [{ "pos": "adj.", "meanings": ["短暂的", "转瞬即逝的"] }],
      "examples": [{ "en": "Ephemeral sessions free memory.", "zh": "临时会话会立即释放内存。" }],
      "synonyms": ["transient", "fleeting"]
    }
    \`\`\``;
    const entry = parseDictionaryJson(raw, 'ephemeral');
    expect(entry?.word).toBe('ephemeral');
    expect(entry?.phonetic).toBe('/ɪˈfem.ər.əl/');
    expect(entry?.definitions[0]?.pos).toBe('adj.');
    expect(entry?.synonyms).toEqual(['transient', 'fleeting']);
  });

  it('extracts partial streaming JSON fields progressively', () => {
    const partial = '{"word": "leverage", "phonetic": "/ˈlev.ər.ɪdʒ/", "contextMeaning": "充分利用';
    const parsed = parsePartialDictionaryJson(partial, 'leverage');
    expect(parsed?.word).toBe('leverage');
    expect(parsed?.phonetic).toBe('/ˈlev.ər.ɪdʒ/');
  });
});

describe('Chrome Built-in AI stream & availability helpers', () => {
  it('merges both incremental and cumulative streaming chunks safely', () => {
    expect(mergeStreamChunk('Hello', ' world', false)).toBe('Hello world');
    expect(mergeStreamChunk('Hello world', 'Hello world!', false)).toBe('Hello world!');
    expect(mergeStreamChunk('Hello', 'Hello world', true)).toBe('Hello world');
  });

  it('normalizes legacy and modern availability enums', () => {
    expect(normalizeAvailability('available')).toBe('available');
    expect(normalizeAvailability('readily')).toBe('available');
    expect(normalizeAvailability('downloadable')).toBe('downloadable');
    expect(normalizeAvailability('after-download')).toBe('downloadable');
    expect(normalizeAvailability('no')).toBe('unavailable');
    expect(normalizeAvailability(undefined)).toBe('unsupported');
  });
});

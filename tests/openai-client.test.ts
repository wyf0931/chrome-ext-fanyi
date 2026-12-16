import { describe, expect, it } from 'vitest';
import {
  extractOpenAIStreamDelta,
  resolveChatCompletionsUrl,
  resolveModelsListUrl,
} from '../src/core/ai/openai-client';
import { describeProvider } from '../src/core/ai/provider-router';
import { DEFAULT_SETTINGS } from '../src/core/types';

describe('OpenAI-compatible endpoint URL resolution', () => {
  it('normalizes root, /v1, /openai, and full chat/completions URLs cleanly', () => {
    expect(resolveChatCompletionsUrl('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(resolveChatCompletionsUrl('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(
      resolveChatCompletionsUrl('https://generativelanguage.googleapis.com/v1beta/openai'),
    ).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect(resolveChatCompletionsUrl('http://localhost:11434/v1/chat/completions')).toBe(
      'http://localhost:11434/v1/chat/completions',
    );
  });

  it('derives /models discovery URLs cleanly', () => {
    expect(resolveModelsListUrl('https://api.openai.com/v1')).toBe(
      'https://api.openai.com/v1/models',
    );
    expect(resolveModelsListUrl('http://localhost:11434/v1/chat/completions')).toBe(
      'http://localhost:11434/v1/models',
    );
  });
});

describe('OpenAI SSE streaming delta extraction', () => {
  it('extracts incremental content deltas and detects [DONE]', () => {
    expect(
      extractOpenAIStreamDelta(
        '{"id":"1","choices":[{"delta":{"content":"过早优化"}}]}',
      ),
    ).toEqual({ delta: '过早优化', done: false });

    expect(extractOpenAIStreamDelta('[DONE]')).toEqual({ delta: '', done: true });
    expect(extractOpenAIStreamDelta('{"choices":[{"delta":{}}]}')).toEqual({
      delta: '',
      done: false,
    });
    expect(extractOpenAIStreamDelta('invalid-json')).toEqual({ delta: '', done: false });
  });
});

describe('Multi-provider descriptor & cache scoping', () => {
  it('produces isolated cache scopes per provider & model', () => {
    const byok = describeProvider('openai-compatible', DEFAULT_SETTINGS);
    const ollama = describeProvider('ollama', DEFAULT_SETTINGS);
    const nano = describeProvider('chrome-nano', DEFAULT_SETTINGS);

    expect(byok.engineLabel).toBe('DeepSeek · deepseek-chat');
    expect(ollama.engineLabel).toBe('Ollama · qwen2.5:7b');
    expect(nano.engineLabel).toBe('Chrome Gemini Nano');
    expect(new Set([byok.cacheScope, ollama.cacheScope, nano.cacheScope]).size).toBe(3);
  });
});

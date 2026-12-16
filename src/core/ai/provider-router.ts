import { getSettings } from '../storage';
import type { ProviderId, StreamEngineTag, UserSettings } from '../types';
import {
  ProviderRequestError,
  streamOpenAICompatible,
} from './openai-client';
import { chromeAIRuntime, LocalAIError } from './runtime';

export interface ActiveProviderResolution {
  provider: ProviderId;
  engineTag: StreamEngineTag;
  engineLabel: string;
  cacheScope: string;
}

export function describeProvider(
  provider: ProviderId,
  settings: UserSettings,
): ActiveProviderResolution {
  if (provider === 'openai-compatible') {
    const label = settings.openai.label || 'OpenAI 兼容';
    const model = settings.openai.model || '未选模型';
    return {
      provider,
      engineTag: 'openai-compatible',
      engineLabel: `${label} · ${model}`,
      cacheScope: `openai:${settings.openai.baseUrl}:${model}`,
    };
  }

  if (provider === 'ollama') {
    const hostLabel = settings.ollama.presetId === 'lmstudio' ? 'LM Studio' : 'Ollama';
    const model = settings.ollama.model || 'local-model';
    return {
      provider,
      engineTag: 'ollama',
      engineLabel: `${hostLabel} · ${model}`,
      cacheScope: `ollama:${settings.ollama.baseUrl}:${model}`,
    };
  }

  return {
    provider: 'chrome-nano',
    engineTag: 'gemini-nano',
    engineLabel: 'Chrome Gemini Nano',
    cacheScope: 'chrome-nano',
  };
}

export async function resolveActiveProvider(
  override?: ProviderId,
): Promise<{ settings: UserSettings; resolved: ActiveProviderResolution }> {
  const settings = await getSettings();
  const provider = override ?? settings.activeProvider;
  return {
    settings,
    resolved: describeProvider(provider, settings),
  };
}

export async function streamWithProvider(params: {
  settings: UserSettings;
  provider: ProviderId;
  profileKey: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  topK?: number;
  jsonMode?: boolean;
  responseConstraint?: Record<string, unknown>;
  signal?: AbortSignal;
  onEngineSwitch?: (resolved: ActiveProviderResolution) => void;
  onChunk: (fullText: string) => void;
}): Promise<{ text: string; resolved: ActiveProviderResolution }> {
  const { settings, provider } = params;

  const runFor = async (target: ProviderId): Promise<{ text: string; resolved: ActiveProviderResolution }> => {
    const resolved = describeProvider(target, settings);

    if (target === 'openai-compatible') {
      const text = await streamOpenAICompatible({
        baseUrl: settings.openai.baseUrl,
        apiKey: settings.openai.apiKey,
        model: settings.openai.model,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        temperature: params.temperature,
        jsonMode: params.jsonMode,
        isLocalServer: false,
        signal: params.signal,
        onChunk: params.onChunk,
      });
      return { text, resolved };
    }

    if (target === 'ollama') {
      const text = await streamOpenAICompatible({
        baseUrl: settings.ollama.baseUrl,
        model: settings.ollama.model,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        temperature: params.temperature,
        jsonMode: params.jsonMode,
        isLocalServer: true,
        signal: params.signal,
        onChunk: params.onChunk,
      });
      return { text, resolved };
    }

    const text = await chromeAIRuntime.streamPrompt({
      profileKey: params.profileKey,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      temperature: params.temperature,
      topK: params.topK,
      responseConstraint: params.responseConstraint,
      signal: params.signal,
      onChunk: params.onChunk,
    });
    return { text, resolved };
  };

  try {
    return await runFor(provider);
  } catch (err) {
    // Smart optional fallback: if Chrome Nano or Ollama is unavailable AND user has BYOK configured,
    // seamlessly fall back to OpenAI-compatible BYOK when autoFallbackToByok is enabled!
    const isUnavailable =
      (err instanceof LocalAIError && (err.code === 'UNAVAILABLE' || err.code === 'DOWNLOAD_REQUIRED')) ||
      (err instanceof ProviderRequestError && err.code === 'UNAVAILABLE');

    const hasByokReady = Boolean(
      settings.openai.baseUrl.trim() &&
        settings.openai.apiKey.trim() &&
        settings.openai.model.trim(),
    );

    if (
      isUnavailable &&
      provider !== 'openai-compatible' &&
      settings.autoFallbackToByok &&
      hasByokReady &&
      !params.signal?.aborted
    ) {
      const fallbackResolved = describeProvider('openai-compatible', settings);
      params.onEngineSwitch?.(fallbackResolved);
      return await runFor('openai-compatible');
    }

    throw err;
  }
}

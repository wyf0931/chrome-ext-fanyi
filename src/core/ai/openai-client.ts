import type { ProviderTestResult } from '../types';

export class ProviderRequestError extends Error {
  readonly code: 'CONFIG_REQUIRED' | 'UNAVAILABLE' | 'ABORTED' | 'RUNTIME_ERROR';
  readonly hint?: string;

  constructor(
    code: 'CONFIG_REQUIRED' | 'UNAVAILABLE' | 'ABORTED' | 'RUNTIME_ERROR',
    message: string,
    hint?: string,
  ) {
    super(message);
    this.name = 'ProviderRequestError';
    this.code = code;
    this.hint = hint;
  }
}

/**
 * Normalizes any user-entered OpenAI-compatible base URL into a clean chat completions endpoint.
 * Handles:
 * - https://api.deepseek.com -> https://api.deepseek.com/v1/chat/completions
 * - https://api.deepseek.com/v1 -> https://api.deepseek.com/v1/chat/completions
 * - https://generativelanguage.googleapis.com/v1beta/openai -> .../v1beta/openai/chat/completions
 * - https://custom.host/v1/chat/completions -> unchanged
 */
export function resolveChatCompletionsUrl(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new ProviderRequestError(
      'CONFIG_REQUIRED',
      '尚未填写接口地址（Base URL）。',
      '请前往侧边栏「模型与设置」选择预设或填写 OpenAI 兼容接口地址。',
    );
  }
  if (/\/chat\/completions$/i.test(trimmed)) {
    return trimmed;
  }
  if (/\/(v\d+(?:beta)?|openai|api)$/i.test(trimmed) || trimmed.includes('/v1')) {
    return `${trimmed}/chat/completions`;
  }
  return `${trimmed}/v1/chat/completions`;
}

export function resolveModelsListUrl(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/chat\/completions$/i.test(trimmed)) {
    return trimmed.replace(/\/chat\/completions$/i, '/models');
  }
  if (/\/(v\d+(?:beta)?|openai|api)$/i.test(trimmed) || trimmed.includes('/v1')) {
    return `${trimmed}/models`;
  }
  return `${trimmed}/v1/models`;
}

/**
 * Pure SSE line parser for OpenAI-compatible chat.completion.chunk payloads.
 */
export function extractOpenAIStreamDelta(dataLine: string): {
  delta: string;
  done: boolean;
} {
  const trimmed = dataLine.trim();
  if (!trimmed) return { delta: '', done: false };
  if (trimmed === '[DONE]') return { delta: '', done: true };

  try {
    const parsed = JSON.parse(trimmed) as {
      choices?: Array<{
        delta?: { content?: string | null };
        message?: { content?: string | null };
      }>;
    };
    const choice = parsed.choices?.[0];
    const content = choice?.delta?.content ?? choice?.message?.content ?? '';
    return { delta: typeof content === 'string' ? content : '', done: false };
  } catch {
    return { delta: '', done: false };
  }
}

export async function streamOpenAICompatible(params: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  jsonMode?: boolean;
  isLocalServer?: boolean;
  signal?: AbortSignal;
  onChunk: (fullText: string) => void;
}): Promise<string> {
  const endpoint = resolveChatCompletionsUrl(params.baseUrl);
  const model = params.model.trim();
  const apiKey = params.apiKey?.trim() ?? '';

  if (!model) {
    throw new ProviderRequestError(
      'CONFIG_REQUIRED',
      '尚未填写模型名称（Model）。',
      '请前往侧边栏「模型与设置」选择或填写模型 ID（例如 deepseek-chat、gpt-4o-mini 或 qwen2.5:7b）。',
    );
  }

  if (!params.isLocalServer && !apiKey) {
    throw new ProviderRequestError(
      'CONFIG_REQUIRED',
      '尚未配置 API Key。',
      '请点击右上角侧边栏图标 →「模型与设置」，填入你自己的 API Key（仅保存在本机浏览器，不经任何第三方中转），或切换至本机 Ollama / Chrome 内置模型。',
    );
  }

  const doFetch = async (useJsonMode: boolean): Promise<Response> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const body: Record<string, unknown> = {
      model,
      stream: true,
      temperature: params.temperature ?? 0.25,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
    };

    if (useJsonMode) {
      body.response_format = { type: 'json_object' };
    }

    try {
      return await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: params.signal,
      });
    } catch (err) {
      if (params.signal?.aborted) {
        throw new ProviderRequestError('ABORTED', '请求已取消');
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (params.isLocalServer) {
        throw new ProviderRequestError(
          'UNAVAILABLE',
          `无法连接本机模型服务（${endpoint}）`,
          `请确认 Ollama / LM Studio 已启动并监听对应端口（底层错误：${msg}）。`,
        );
      }
      throw new ProviderRequestError(
        'RUNTIME_ERROR',
        `网络请求失败：${msg}`,
        '请检查接口地址（Base URL）是否正确，以及当前网络是否可访问该模型服务。',
      );
    }
  };

  let response = await doFetch(Boolean(params.jsonMode));

  // Some custom OpenAI-compatible endpoints reject response_format: json_object with HTTP 400 -> retry smoothly
  if (!response.ok && response.status === 400 && params.jsonMode) {
    response = await doFetch(false);
  }

  if (!response.ok) {
    const rawBody = await response.text().catch(() => '');
    let apiErrorMsg = rawBody.slice(0, 220);
    try {
      const parsed = JSON.parse(rawBody) as { error?: { message?: string } | string };
      if (typeof parsed.error === 'string') apiErrorMsg = parsed.error;
      else if (parsed.error?.message) apiErrorMsg = parsed.error.message;
    } catch {
      // Keep raw excerpt
    }

    if (response.status === 401) {
      throw new ProviderRequestError(
        'CONFIG_REQUIRED',
        'API Key 鉴权失败（HTTP 401）。',
        `请检查「模型与设置」中的 API Key 是否有效且无多余空格。${apiErrorMsg ? `（${apiErrorMsg}）` : ''}`,
      );
    }

    if (response.status === 403 && params.isLocalServer) {
      throw new ProviderRequestError(
        'UNAVAILABLE',
        '本机 Ollama 拒绝了来自 Chrome 扩展的跨域请求（HTTP 403）。',
        '请在终端执行：launchctl setenv OLLAMA_ORIGINS "*" 并重启 Ollama（或使用 OLLAMA_ORIGINS=* ollama serve 启动）。',
      );
    }

    if (response.status === 404) {
      throw new ProviderRequestError(
        'RUNTIME_ERROR',
        `接口路径或模型不存在（HTTP 404）：${model}`,
        `请检查 Base URL 与 Model 名称是否正确。${apiErrorMsg ? `（${apiErrorMsg}）` : ''}`,
      );
    }

    if (response.status === 429) {
      throw new ProviderRequestError(
        'RUNTIME_ERROR',
        '请求频率受限或账户余额不足（HTTP 429）。',
        apiErrorMsg || '请稍后重试或检查模型服务商配额。',
      );
    }

    throw new ProviderRequestError(
      'RUNTIME_ERROR',
      `模型服务返回错误（HTTP ${response.status}）`,
      apiErrorMsg || '请检查模型配置或稍后重试。',
    );
  }

  // Handle non-streaming JSON response gracefully if a proxy ignores stream: true
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const full = (json.choices?.[0]?.message?.content ?? '').trim();
    if (full) params.onChunk(full);
    return full;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new ProviderRequestError('RUNTIME_ERROR', '模型响应流不可读取。');
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';

  try {
    while (true) {
      if (params.signal?.aborted) {
        throw new ProviderRequestError('ABORTED', '请求已取消');
      }

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;
        if (!trimmed.startsWith('data:')) continue;

        const payload = trimmed.slice(5).trim();
        const { delta, done: isDone } = extractOpenAIStreamDelta(payload);
        if (isDone) break;
        if (delta) {
          accumulated += delta;
          params.onChunk(accumulated);
        }
      }
    }

    // Flush remaining decoder bytes
    const tail = buffer + decoder.decode();
    if (tail.trim().startsWith('data:')) {
      const { delta } = extractOpenAIStreamDelta(tail.trim().slice(5).trim());
      if (delta) {
        accumulated += delta;
        params.onChunk(accumulated);
      }
    }
  } catch (err) {
    if (err instanceof ProviderRequestError) throw err;
    if (params.signal?.aborted) {
      throw new ProviderRequestError('ABORTED', '请求已取消');
    }
    throw new ProviderRequestError(
      'RUNTIME_ERROR',
      `流式接收中断：${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore
    }
  }

  return accumulated.trim();
}

/**
 * Discovers available model IDs from either an OpenAI-compatible /v1/models endpoint
 * or Ollama's native /api/tags endpoint.
 */
export async function discoverModels(params: {
  baseUrl: string;
  apiKey?: string;
  isOllama?: boolean;
}): Promise<string[]> {
  const modelsUrl = resolveModelsListUrl(params.baseUrl);
  const headers: Record<string, string> = {};
  if (params.apiKey?.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`;
  }

  const ids = new Set<string>();

  // Try OpenAI-compatible /v1/models first
  if (modelsUrl) {
    try {
      const res = await fetch(modelsUrl, { headers });
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        if (Array.isArray(json.data)) {
          for (const item of json.data) {
            if (typeof item?.id === 'string' && item.id.trim()) {
              ids.add(item.id.trim());
            }
          }
        }
      }
    } catch {
      // Fall through to Ollama /api/tags if applicable
    }
  }

  // Also check Ollama's /api/tags endpoint when probing localhost
  if (params.isOllama && ids.size === 0) {
    try {
      const origin = new URL(params.baseUrl).origin;
      const res = await fetch(`${origin}/api/tags`);
      if (res.ok) {
        const json = (await res.json()) as { models?: Array<{ name?: string }> };
        if (Array.isArray(json.models)) {
          for (const m of json.models) {
            if (typeof m?.name === 'string' && m.name.trim()) {
              ids.add(m.name.trim());
            }
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  return Array.from(ids).sort((a, b) => a.localeCompare(b));
}

export async function testOpenAICompatibleConnection(params: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  isLocalServer?: boolean;
}): Promise<ProviderTestResult> {
  const start = performance.now();
  try {
    const sample = await streamOpenAICompatible({
      baseUrl: params.baseUrl,
      apiKey: params.apiKey,
      model: params.model,
      systemPrompt: 'Translate the English phrase into natural Simplified Chinese. Output only the translation.',
      userPrompt: 'Built for clarity.',
      temperature: 0.1,
      isLocalServer: params.isLocalServer,
      onChunk: () => {},
    });
    return {
      ok: true,
      elapsedMs: Math.round(performance.now() - start),
      sample,
    };
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - start);
    if (err instanceof ProviderRequestError) {
      return { ok: false, elapsedMs, error: err.message, hint: err.hint };
    }
    return {
      ok: false,
      elapsedMs,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

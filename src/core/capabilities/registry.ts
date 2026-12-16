import { ProviderRequestError } from '../ai/openai-client';
import {
  resolveActiveProvider,
  streamWithProvider,
  type ActiveProviderResolution,
} from '../ai/provider-router';
import { chromeAIRuntime, LocalAIError } from '../ai/runtime';
import {
  buildDictionarySystemPrompt,
  buildDictionaryUserPrompt,
  buildOutlineSystemPrompt,
  buildSummarizeFallbackSystemPrompt,
  buildTranslateSystemPrompt,
  buildTranslateUserPrompt,
  DICTIONARY_JSON_SCHEMA,
  parseDictionaryJson,
  parsePartialDictionaryJson,
} from '../prompts';
import { detectDirection, resolveCapability } from '../router';
import { buildCacheKey, getCachedResult, setCachedResult } from '../storage';
import type {
  CapabilityId,
  DictionaryEntry,
  ExecutionRequest,
  PortServerEvent,
  ResolvedDirection,
  StreamEngineTag,
  UserSettings,
} from '../types';

/**
 * Extensible Capability Descriptor.
 * Adding a new AI capability (e.g. Rewriter, Proofreader, Writer, Explain)
 * only requires defining one descriptor + executor here and registering it in CAPABILITY_REGISTRY.
 */
export interface CapabilityDescriptor {
  id: CapabilityId;
  label: string;
  shortLabel: string;
  contextMenuTitle: string;
  description: string;
  showInModeTabs: boolean;
}

export const CAPABILITY_REGISTRY: Record<CapabilityId, CapabilityDescriptor> = {
  translate: {
    id: 'translate',
    label: '翻译 / 查词',
    shortLabel: '译文',
    contextMenuTitle: '翻译 / 查词 "%s"',
    description: '中英地道互译，自动识别单词切换精排版词典态',
    showInModeTabs: true,
  },
  dictionary: {
    id: 'dictionary',
    label: '语境词典',
    shortLabel: '查词',
    contextMenuTitle: '精查词义 "%s"',
    description: '结合上下文原句，输出音标、词性释义、双语例句与近义词',
    showInModeTabs: false,
  },
  summarize: {
    id: 'summarize',
    label: '提炼摘要',
    shortLabel: '摘要',
    contextMenuTitle: '提炼要点 / 摘要',
    description: '提炼文章或段落核心要点、TL;DR 或精炼标题',
    showInModeTabs: true,
  },
  outline: {
    id: 'outline',
    label: '生成大纲',
    shortLabel: '大纲',
    contextMenuTitle: '提取结构大纲 (Outline)',
    description: '梳理长文或段落的逻辑层次，输出结构化 Markdown 大纲',
    showInModeTabs: true,
  },
};

export const MODE_TAB_CAPABILITIES: CapabilityDescriptor[] = [
  CAPABILITY_REGISTRY.translate,
  CAPABILITY_REGISTRY.summarize,
  CAPABILITY_REGISTRY.outline,
];

/**
 * Unified capability execution pipeline shared by Popup, Webpage Popover, and Side Panel.
 * Supports OpenAI-Compatible BYOK, Local Ollama / LM Studio, and Chrome Built-in AI seamlessly.
 */
export async function executeCapability(
  request: ExecutionRequest,
  signal: AbortSignal,
  emit: (event: PortServerEvent) => void,
): Promise<void> {
  const startedAt = performance.now();
  const cleanText = request.text.trim();

  if (!cleanText) {
    emit({
      type: 'error',
      requestId: request.requestId,
      code: 'EMPTY_INPUT',
      message: '请输入或选中需要处理的文本。',
    });
    return;
  }

  const { settings, resolved } = await resolveActiveProvider(request.providerOverride);
  const resolvedCapability = resolveCapability(request.capability, cleanText);
  const resolvedDirection: ResolvedDirection = detectDirection(cleanText, request.direction);
  const tone = request.tone ?? settings.defaultTone ?? 'natural';
  const summaryStyle = request.summaryStyle ?? settings.defaultSummaryStyle ?? 'key-points';

  const cacheKey = buildCacheKey({
    engine: resolved.cacheScope,
    cap: resolvedCapability,
    dir:
      resolvedCapability === 'translate' || resolvedCapability === 'dictionary'
        ? resolvedDirection
        : undefined,
    tone: resolvedCapability === 'translate' ? tone : undefined,
    style: resolvedCapability === 'summarize' ? summaryStyle : undefined,
    ctx: resolvedCapability === 'dictionary' ? request.contextSentence : undefined,
    text: cleanText,
  });

  if (!request.bypassCache) {
    const cached = await getCachedResult(cacheKey);
    if (cached) {
      emit({
        type: 'started',
        requestId: request.requestId,
        resolvedCapability,
        resolvedDirection: cached.resolvedDirection ?? resolvedDirection,
        engine: 'local-cache',
        engineLabel: `本地缓存 · ${resolved.engineLabel}`,
        fromCache: true,
      });
      emit({
        type: 'done',
        requestId: request.requestId,
        resolvedCapability,
        resolvedDirection: cached.resolvedDirection ?? resolvedDirection,
        text: cached.text,
        dictionary: cached.dictionary,
        engine: 'local-cache',
        engineLabel: `本地缓存 · ${resolved.engineLabel}`,
        elapsedMs: Math.max(1, Math.round(performance.now() - startedAt)),
        fromCache: true,
      });
      return;
    }
  }

  try {
    if (resolvedCapability === 'dictionary') {
      await runDictionaryCapability({
        settings,
        resolved,
        request,
        cleanText,
        resolvedDirection,
        cacheKey,
        startedAt,
        signal,
        emit,
      });
      return;
    }

    if (resolvedCapability === 'translate') {
      await runTranslateCapability({
        settings,
        resolved,
        request,
        cleanText,
        resolvedDirection,
        tone,
        cacheKey,
        startedAt,
        signal,
        emit,
      });
      return;
    }

    if (resolvedCapability === 'summarize') {
      await runSummarizeCapability({
        settings,
        resolved,
        request,
        cleanText,
        resolvedDirection,
        summaryStyle,
        cacheKey,
        startedAt,
        signal,
        emit,
      });
      return;
    }

    await runOutlineCapability({
      settings,
      resolved,
      request,
      cleanText,
      cacheKey,
      startedAt,
      signal,
      emit,
    });
  } catch (err) {
    if (err instanceof ProviderRequestError) {
      if (err.code === 'ABORTED') return;
      emit({
        type: 'error',
        requestId: request.requestId,
        code: err.code,
        message: err.message,
        hint: err.hint,
      });
      return;
    }
    if (err instanceof LocalAIError) {
      if (err.code === 'ABORTED') return;
      emit({
        type: 'error',
        requestId: request.requestId,
        code: err.code,
        message: err.message,
        hint: err.hint,
      });
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    emit({
      type: 'error',
      requestId: request.requestId,
      code: 'RUNTIME_ERROR',
      message: `模型推理出现异常：${message}`,
    });
  }
}

async function runTranslateCapability(args: {
  settings: UserSettings;
  resolved: ActiveProviderResolution;
  request: ExecutionRequest;
  cleanText: string;
  resolvedDirection: ResolvedDirection;
  tone: 'natural' | 'technical' | 'concise';
  cacheKey: string;
  startedAt: number;
  signal: AbortSignal;
  emit: (event: PortServerEvent) => void;
}): Promise<void> {
  const { settings, resolved, request, cleanText, resolvedDirection, tone, cacheKey, startedAt, signal, emit } = args;

  let active = resolved;
  emit({
    type: 'started',
    requestId: request.requestId,
    resolvedCapability: 'translate',
    resolvedDirection,
    engine: active.engineTag,
    engineLabel: active.engineLabel,
  });

  const result = await streamWithProvider({
    settings,
    provider: active.provider,
    profileKey: `translate:${resolvedDirection}:${tone}`,
    systemPrompt: buildTranslateSystemPrompt(resolvedDirection, tone),
    userPrompt: buildTranslateUserPrompt(cleanText, resolvedDirection, request.contextSentence),
    temperature: tone === 'technical' ? 0.15 : 0.25,
    topK: 3,
    signal,
    onEngineSwitch: (next) => {
      active = next;
      emit({
        type: 'started',
        requestId: request.requestId,
        resolvedCapability: 'translate',
        resolvedDirection,
        engine: next.engineTag,
        engineLabel: next.engineLabel,
      });
    },
    onChunk: (fullText) => {
      emit({
        type: 'chunk',
        requestId: request.requestId,
        resolvedCapability: 'translate',
        text: fullText,
      });
    },
  });

  await setCachedResult({
    key: cacheKey,
    capability: 'translate',
    resolvedDirection,
    text: result.text,
    updatedAt: Date.now(),
  });

  emit({
    type: 'done',
    requestId: request.requestId,
    resolvedCapability: 'translate',
    resolvedDirection,
    text: result.text,
    engine: result.resolved.engineTag,
    engineLabel: result.resolved.engineLabel,
    elapsedMs: Math.round(performance.now() - startedAt),
  });
}

async function runDictionaryCapability(args: {
  settings: UserSettings;
  resolved: ActiveProviderResolution;
  request: ExecutionRequest;
  cleanText: string;
  resolvedDirection: ResolvedDirection;
  cacheKey: string;
  startedAt: number;
  signal: AbortSignal;
  emit: (event: PortServerEvent) => void;
}): Promise<void> {
  const { settings, resolved, request, cleanText, resolvedDirection, cacheKey, startedAt, signal, emit } = args;

  let active = resolved;
  emit({
    type: 'started',
    requestId: request.requestId,
    resolvedCapability: 'dictionary',
    resolvedDirection,
    engine: active.engineTag,
    engineLabel: active.engineLabel,
  });

  const result = await streamWithProvider({
    settings,
    provider: active.provider,
    profileKey: `dictionary:${resolvedDirection}`,
    systemPrompt: buildDictionarySystemPrompt(resolvedDirection),
    userPrompt: buildDictionaryUserPrompt(cleanText, request.contextSentence),
    temperature: 0.2,
    topK: 3,
    jsonMode: true,
    responseConstraint: DICTIONARY_JSON_SCHEMA,
    signal,
    onEngineSwitch: (next) => {
      active = next;
      emit({
        type: 'started',
        requestId: request.requestId,
        resolvedCapability: 'dictionary',
        resolvedDirection,
        engine: next.engineTag,
        engineLabel: next.engineLabel,
      });
    },
    onChunk: (fullText) => {
      emit({
        type: 'chunk',
        requestId: request.requestId,
        resolvedCapability: 'dictionary',
        text: fullText,
        dictionary: parsePartialDictionaryJson(fullText, cleanText),
      });
    },
  });

  const dictionary: DictionaryEntry | undefined = parseDictionaryJson(result.text, cleanText);

  await setCachedResult({
    key: cacheKey,
    capability: 'dictionary',
    resolvedDirection,
    text: result.text,
    dictionary,
    updatedAt: Date.now(),
  });

  emit({
    type: 'done',
    requestId: request.requestId,
    resolvedCapability: 'dictionary',
    resolvedDirection,
    text: result.text,
    dictionary,
    engine: result.resolved.engineTag,
    engineLabel: result.resolved.engineLabel,
    elapsedMs: Math.round(performance.now() - startedAt),
  });
}

async function runSummarizeCapability(args: {
  settings: UserSettings;
  resolved: ActiveProviderResolution;
  request: ExecutionRequest;
  cleanText: string;
  resolvedDirection: ResolvedDirection;
  summaryStyle: 'key-points' | 'tldr' | 'headline';
  cacheKey: string;
  startedAt: number;
  signal: AbortSignal;
  emit: (event: PortServerEvent) => void;
}): Promise<void> {
  const {
    settings,
    resolved,
    request,
    cleanText,
    resolvedDirection,
    summaryStyle,
    cacheKey,
    startedAt,
    signal,
    emit,
  } = args;

  const isSourceChinese = resolvedDirection === 'zh-to-en';
  let engineTag: StreamEngineTag = resolved.engineTag;
  let engineLabel = resolved.engineLabel;
  let finalText: string | null = null;

  // When Chrome Nano is the active provider and text is English, try Chrome's native Summarizer API first
  if (resolved.provider === 'chrome-nano' && !isSourceChinese) {
    let startedNative = false;
    finalText = await chromeAIRuntime.tryNativeSummarizeStreaming({
      text: cleanText,
      style: summaryStyle,
      context: request.pageTitle ? `Page title: ${request.pageTitle}` : undefined,
      signal,
      onChunk: (fullText) => {
        if (!startedNative) {
          startedNative = true;
          engineTag = 'chrome-summarizer';
          engineLabel = 'Chrome Summarizer';
          emit({
            type: 'started',
            requestId: request.requestId,
            resolvedCapability: 'summarize',
            engine: engineTag,
            engineLabel,
          });
        }
        emit({
          type: 'chunk',
          requestId: request.requestId,
          resolvedCapability: 'summarize',
          text: fullText,
        });
      },
    });
  }

  if (finalText === null) {
    emit({
      type: 'started',
      requestId: request.requestId,
      resolvedCapability: 'summarize',
      engine: resolved.engineTag,
      engineLabel: resolved.engineLabel,
    });

    const result = await streamWithProvider({
      settings,
      provider: resolved.provider,
      profileKey: `summarize:${summaryStyle}:zh`,
      systemPrompt: buildSummarizeFallbackSystemPrompt(summaryStyle, 'zh'),
      userPrompt: request.pageTitle
        ? `Title: ${request.pageTitle}\n\nContent:\n${cleanText}`
        : cleanText,
      temperature: 0.25,
      topK: 3,
      signal,
      onEngineSwitch: (next) => {
        engineTag = next.engineTag;
        engineLabel = next.engineLabel;
        emit({
          type: 'started',
          requestId: request.requestId,
          resolvedCapability: 'summarize',
          engine: next.engineTag,
          engineLabel: next.engineLabel,
        });
      },
      onChunk: (fullText) => {
        emit({
          type: 'chunk',
          requestId: request.requestId,
          resolvedCapability: 'summarize',
          text: fullText,
        });
      },
    });
    finalText = result.text;
    engineTag = result.resolved.engineTag;
    engineLabel = result.resolved.engineLabel;
  }

  await setCachedResult({
    key: cacheKey,
    capability: 'summarize',
    text: finalText,
    updatedAt: Date.now(),
  });

  emit({
    type: 'done',
    requestId: request.requestId,
    resolvedCapability: 'summarize',
    text: finalText,
    engine: engineTag,
    engineLabel,
    elapsedMs: Math.round(performance.now() - startedAt),
  });
}

async function runOutlineCapability(args: {
  settings: UserSettings;
  resolved: ActiveProviderResolution;
  request: ExecutionRequest;
  cleanText: string;
  cacheKey: string;
  startedAt: number;
  signal: AbortSignal;
  emit: (event: PortServerEvent) => void;
}): Promise<void> {
  const { settings, resolved, request, cleanText, cacheKey, startedAt, signal, emit } = args;

  emit({
    type: 'started',
    requestId: request.requestId,
    resolvedCapability: 'outline',
    engine: resolved.engineTag,
    engineLabel: resolved.engineLabel,
  });

  const result = await streamWithProvider({
    settings,
    provider: resolved.provider,
    profileKey: 'outline:zh',
    systemPrompt: buildOutlineSystemPrompt('zh'),
    userPrompt: request.pageTitle
      ? `Title: ${request.pageTitle}\n\nExtract a clear structural outline from:\n${cleanText}`
      : `Extract a clear structural outline from:\n${cleanText}`,
    temperature: 0.2,
    topK: 3,
    signal,
    onEngineSwitch: (next) => {
      emit({
        type: 'started',
        requestId: request.requestId,
        resolvedCapability: 'outline',
        engine: next.engineTag,
        engineLabel: next.engineLabel,
      });
    },
    onChunk: (fullText) => {
      emit({
        type: 'chunk',
        requestId: request.requestId,
        resolvedCapability: 'outline',
        text: fullText,
      });
    },
  });

  await setCachedResult({
    key: cacheKey,
    capability: 'outline',
    text: result.text,
    updatedAt: Date.now(),
  });

  emit({
    type: 'done',
    requestId: request.requestId,
    resolvedCapability: 'outline',
    text: result.text,
    engine: result.resolved.engineTag,
    engineLabel: result.resolved.engineLabel,
    elapsedMs: Math.round(performance.now() - startedAt),
  });
}

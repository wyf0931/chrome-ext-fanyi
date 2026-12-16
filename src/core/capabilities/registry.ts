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
} from '../types';

/**
 * Extensible Capability Descriptor.
 * Adding a new Chrome Built-in AI capability (e.g. Rewriter, Proofreader, Writer, Explain)
 * only requires defining one descriptor + executor here and registering it in CAPABILITY_REGISTRY.
 */
export interface CapabilityDescriptor {
  id: CapabilityId;
  label: string;
  shortLabel: string;
  contextMenuTitle: string;
  description: string;
  primaryEngine: 'LanguageModel' | 'Summarizer';
  showInModeTabs: boolean;
}

export const CAPABILITY_REGISTRY: Record<CapabilityId, CapabilityDescriptor> = {
  translate: {
    id: 'translate',
    label: '翻译 / 查词',
    shortLabel: '译文',
    contextMenuTitle: '翻译 / 查词 "%s"',
    description: '本地 Gemini Nano 中英地道互译，自动识别单词切换词典态',
    primaryEngine: 'LanguageModel',
    showInModeTabs: true,
  },
  dictionary: {
    id: 'dictionary',
    label: '语境词典',
    shortLabel: '查词',
    contextMenuTitle: '精查词义 "%s"',
    description: '结合上下文原句，输出音标、词性释义、双语例句与近义词',
    primaryEngine: 'LanguageModel',
    showInModeTabs: false, // Seamlessly merged with 'translate' in the UI segmented control
  },
  summarize: {
    id: 'summarize',
    label: '提炼摘要',
    shortLabel: '摘要',
    contextMenuTitle: '提炼要点 / 摘要',
    description: '优先调用 Chrome Built-in Summarizer API，自动降级 Gemini Nano',
    primaryEngine: 'Summarizer',
    showInModeTabs: true,
  },
  outline: {
    id: 'outline',
    label: '生成大纲',
    shortLabel: '大纲',
    contextMenuTitle: '提取结构大纲 (Outline)',
    description: '梳理长文或段落的逻辑层次，输出结构化 Markdown 大纲',
    primaryEngine: 'LanguageModel',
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

  const resolvedCapability = resolveCapability(request.capability, cleanText);
  const resolvedDirection: ResolvedDirection = detectDirection(cleanText, request.direction);
  const tone = request.tone ?? 'natural';
  const summaryStyle = request.summaryStyle ?? 'key-points';

  const cacheKey = buildCacheKey({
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
        elapsedMs: Math.max(1, Math.round(performance.now() - startedAt)),
        fromCache: true,
      });
      return;
    }
  }

  try {
    if (resolvedCapability === 'dictionary') {
      await runDictionaryCapability({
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
      request,
      cleanText,
      resolvedDirection,
      cacheKey,
      startedAt,
      signal,
      emit,
    });
  } catch (err) {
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
      message: `本地推理出现异常：${message}`,
    });
  }
}

async function runTranslateCapability(args: {
  request: ExecutionRequest;
  cleanText: string;
  resolvedDirection: ResolvedDirection;
  tone: 'natural' | 'technical' | 'concise';
  cacheKey: string;
  startedAt: number;
  signal: AbortSignal;
  emit: (event: PortServerEvent) => void;
}): Promise<void> {
  const { request, cleanText, resolvedDirection, tone, cacheKey, startedAt, signal, emit } = args;

  emit({
    type: 'started',
    requestId: request.requestId,
    resolvedCapability: 'translate',
    resolvedDirection,
    engine: 'gemini-nano',
  });

  const finalText = await chromeAIRuntime.streamPrompt({
    profileKey: `translate:${resolvedDirection}:${tone}`,
    systemPrompt: buildTranslateSystemPrompt(resolvedDirection, tone),
    userPrompt: buildTranslateUserPrompt(cleanText, resolvedDirection, request.contextSentence),
    temperature: tone === 'technical' ? 0.15 : 0.25,
    topK: 3,
    signal,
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
    text: finalText,
    updatedAt: Date.now(),
  });

  emit({
    type: 'done',
    requestId: request.requestId,
    resolvedCapability: 'translate',
    resolvedDirection,
    text: finalText,
    engine: 'gemini-nano',
    elapsedMs: Math.round(performance.now() - startedAt),
  });
}

async function runDictionaryCapability(args: {
  request: ExecutionRequest;
  cleanText: string;
  resolvedDirection: ResolvedDirection;
  cacheKey: string;
  startedAt: number;
  signal: AbortSignal;
  emit: (event: PortServerEvent) => void;
}): Promise<void> {
  const { request, cleanText, resolvedDirection, cacheKey, startedAt, signal, emit } = args;

  emit({
    type: 'started',
    requestId: request.requestId,
    resolvedCapability: 'dictionary',
    resolvedDirection,
    engine: 'gemini-nano',
  });

  const finalRaw = await chromeAIRuntime.streamPrompt({
    profileKey: `dictionary:${resolvedDirection}`,
    systemPrompt: buildDictionarySystemPrompt(resolvedDirection),
    userPrompt: buildDictionaryUserPrompt(cleanText, request.contextSentence),
    temperature: 0.2,
    topK: 3,
    responseConstraint: DICTIONARY_JSON_SCHEMA,
    signal,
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

  const dictionary: DictionaryEntry | undefined = parseDictionaryJson(finalRaw, cleanText);

  await setCachedResult({
    key: cacheKey,
    capability: 'dictionary',
    resolvedDirection,
    text: finalRaw,
    dictionary,
    updatedAt: Date.now(),
  });

  emit({
    type: 'done',
    requestId: request.requestId,
    resolvedCapability: 'dictionary',
    resolvedDirection,
    text: finalRaw,
    dictionary,
    engine: 'gemini-nano',
    elapsedMs: Math.round(performance.now() - startedAt),
  });
}

async function runSummarizeCapability(args: {
  request: ExecutionRequest;
  cleanText: string;
  resolvedDirection: ResolvedDirection;
  summaryStyle: 'key-points' | 'tldr' | 'headline';
  cacheKey: string;
  startedAt: number;
  signal: AbortSignal;
  emit: (event: PortServerEvent) => void;
}): Promise<void> {
  const { request, cleanText, resolvedDirection, summaryStyle, cacheKey, startedAt, signal, emit } =
    args;

  // Prefer native Chrome Summarizer API for English content when available;
  // for Chinese content (or when Summarizer API isn't enabled), route to Gemini Nano Prompt API
  // so Chinese users receive crisp Chinese summaries without language drift.
  const isSourceChinese = resolvedDirection === 'zh-to-en';
  let engine: StreamEngineTag = 'gemini-nano';
  let finalText: string | null = null;

  if (!isSourceChinese) {
    finalText = await chromeAIRuntime.tryNativeSummarizeStreaming({
      text: cleanText,
      style: summaryStyle,
      context: request.pageTitle ? `Page title: ${request.pageTitle}` : undefined,
      signal,
      onChunk: (fullText) => {
        if (engine !== 'chrome-summarizer') {
          engine = 'chrome-summarizer';
          emit({
            type: 'started',
            requestId: request.requestId,
            resolvedCapability: 'summarize',
            engine: 'chrome-summarizer',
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
    engine = 'gemini-nano';
    emit({
      type: 'started',
      requestId: request.requestId,
      resolvedCapability: 'summarize',
      engine: 'gemini-nano',
    });

    const outputLang = isSourceChinese ? 'zh' : 'zh';
    finalText = await chromeAIRuntime.streamPrompt({
      profileKey: `summarize:${summaryStyle}:${outputLang}`,
      systemPrompt: buildSummarizeFallbackSystemPrompt(summaryStyle, outputLang),
      userPrompt: request.pageTitle
        ? `Title: ${request.pageTitle}\n\nContent:\n${cleanText}`
        : cleanText,
      temperature: 0.25,
      topK: 3,
      signal,
      onChunk: (fullText) => {
        emit({
          type: 'chunk',
          requestId: request.requestId,
          resolvedCapability: 'summarize',
          text: fullText,
        });
      },
    });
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
    engine,
    elapsedMs: Math.round(performance.now() - startedAt),
  });
}

async function runOutlineCapability(args: {
  request: ExecutionRequest;
  cleanText: string;
  resolvedDirection: ResolvedDirection;
  cacheKey: string;
  startedAt: number;
  signal: AbortSignal;
  emit: (event: PortServerEvent) => void;
}): Promise<void> {
  const { request, cleanText, cacheKey, startedAt, signal, emit } = args;

  emit({
    type: 'started',
    requestId: request.requestId,
    resolvedCapability: 'outline',
    engine: 'gemini-nano',
  });

  const finalText = await chromeAIRuntime.streamPrompt({
    profileKey: 'outline:zh',
    systemPrompt: buildOutlineSystemPrompt('zh'),
    userPrompt: request.pageTitle
      ? `Title: ${request.pageTitle}\n\nExtract a clear structural outline from:\n${cleanText}`
      : `Extract a clear structural outline from:\n${cleanText}`,
    temperature: 0.2,
    topK: 3,
    signal,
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
    text: finalText,
    updatedAt: Date.now(),
  });

  emit({
    type: 'done',
    requestId: request.requestId,
    resolvedCapability: 'outline',
    text: finalText,
    engine: 'gemini-nano',
    elapsedMs: Math.round(performance.now() - startedAt),
  });
}

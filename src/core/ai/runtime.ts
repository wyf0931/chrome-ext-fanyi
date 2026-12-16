import type {
  BuiltInAPIProbe,
  NormalizedAPIStatus,
  SummaryStyle,
} from '../types';
import type {
  ChromeAIAvailability,
  GenericBuiltInAIStatic,
  LanguageModelCreateOptions,
  LanguageModelPromptOptions,
  LanguageModelSession,
  LanguageModelStatic,
  SummarizerCreateOptions,
  SummarizerStatic,
} from './chrome-ai.d';

export class LocalAIError extends Error {
  readonly code: 'UNAVAILABLE' | 'DOWNLOAD_REQUIRED' | 'ABORTED' | 'RUNTIME_ERROR';
  readonly hint?: string;

  constructor(
    code: 'UNAVAILABLE' | 'DOWNLOAD_REQUIRED' | 'ABORTED' | 'RUNTIME_ERROR',
    message: string,
    hint?: string,
  ) {
    super(message);
    this.name = 'LocalAIError';
    this.code = code;
    this.hint = hint;
  }
}

export function normalizeAvailability(raw?: string): NormalizedAPIStatus {
  switch (raw) {
    case 'available':
    case 'readily':
      return 'available';
    case 'downloadable':
    case 'after-download':
      return 'downloadable';
    case 'downloading':
      return 'downloading';
    case 'unavailable':
    case 'no':
      return 'unavailable';
    default:
      return 'unsupported';
  }
}

/**
 * Resolves either modern incremental stream chunks (Chrome 138+ LanguageModel / Summarizer)
 * or legacy cumulative stream snapshots (older ai.languageModel).
 */
export function mergeStreamChunk(
  accumulated: string,
  chunk: string,
  isLegacyCumulative: boolean,
): string {
  if (!chunk) return accumulated;
  if (isLegacyCumulative) {
    return chunk;
  }
  // Safety guard: if an experimental build emits cumulative strings anyway, detect prefix match
  if (accumulated.length >= 6 && chunk.startsWith(accumulated)) {
    return chunk;
  }
  return accumulated + chunk;
}

interface PromptApiResolution {
  api: LanguageModelStatic;
  isLegacy: boolean;
}

interface SummarizerApiResolution {
  api: SummarizerStatic;
  isLegacy: boolean;
}

function resolvePromptAPI(): PromptApiResolution | null {
  if (typeof globalThis.LanguageModel !== 'undefined' && globalThis.LanguageModel) {
    return { api: globalThis.LanguageModel, isLegacy: false };
  }
  if (globalThis.ai?.languageModel) {
    return { api: globalThis.ai.languageModel, isLegacy: true };
  }
  return null;
}

function resolveSummarizerAPI(): SummarizerApiResolution | null {
  if (typeof globalThis.Summarizer !== 'undefined' && globalThis.Summarizer) {
    return { api: globalThis.Summarizer, isLegacy: false };
  }
  if (globalThis.ai?.summarizer) {
    return { api: globalThis.ai.summarizer, isLegacy: true };
  }
  return null;
}

async function probeGenericAPI(
  api: GenericBuiltInAIStatic | undefined,
  options?: Record<string, unknown>,
): Promise<{ status: NormalizedAPIStatus; rawStatus?: string }> {
  if (!api) return { status: 'unsupported' };
  try {
    if (typeof api.availability === 'function') {
      const raw: ChromeAIAvailability = options
        ? await api.availability(options)
        : await api.availability();
      return { status: normalizeAvailability(raw), rawStatus: raw };
    }
    if (typeof api.capabilities === 'function') {
      const caps = await api.capabilities();
      return { status: normalizeAvailability(caps.available), rawStatus: caps.available };
    }
    return { status: 'unsupported' };
  } catch {
    return { status: 'unavailable' };
  }
}

interface PoolEntry {
  session: LanguageModelSession;
  lastUsedAt: number;
}

const MAX_POOLED_BASE_SESSIONS = 4;

/**
 * Central Chrome Built-in AI runtime with:
 * - Pre-warmed LanguageModel base-session pool using native session.clone()
 * - Native Chrome Summarizer API adapter with graceful Gemini Nano fallback
 * - Full Chrome Built-in AI capability probe for future extensibility
 */
export class ChromeAIRuntime {
  private basePool = new Map<string, PoolEntry>();
  private inflightCreations = new Map<string, Promise<LanguageModelSession>>();

  get activePoolSize(): number {
    return this.basePool.size;
  }

  /**
   * Probes all relevant Chrome Built-in AI APIs on this browser.
   * Explicitly excludes Chrome's NMT Translator API by design.
   */
  async probeAllCapabilities(): Promise<BuiltInAPIProbe[]> {
    const promptApi = resolvePromptAPI();
    const summarizerApi = resolveSummarizerAPI();

    const [lm, sum, writer, rewriter, proofreader, detector] = await Promise.all([
      probeGenericAPI(promptApi?.api),
      probeGenericAPI(summarizerApi?.api, { type: 'key-points', format: 'markdown', length: 'medium' }),
      probeGenericAPI(globalThis.Writer ?? globalThis.ai?.writer),
      probeGenericAPI(globalThis.Rewriter ?? globalThis.ai?.rewriter),
      probeGenericAPI(globalThis.Proofreader),
      probeGenericAPI(globalThis.LanguageDetector ?? globalThis.ai?.languageDetector),
    ]);

    return [
      {
        id: 'LanguageModel',
        label: 'Prompt API (Gemini Nano)',
        role: '自然翻译 · 语境查词 · 结构大纲',
        status: lm.status,
        rawStatus: lm.rawStatus,
        usedInV1: true,
      },
      {
        id: 'Summarizer',
        label: 'Summarizer API',
        role: '网页要点提炼 · TL;DR 摘要',
        status: sum.status,
        rawStatus: sum.rawStatus,
        usedInV1: true,
      },
      {
        id: 'Rewriter',
        label: 'Rewriter API',
        role: '扩展预留：语气改写与润色',
        status: rewriter.status,
        rawStatus: rewriter.rawStatus,
        usedInV1: false,
      },
      {
        id: 'Writer',
        label: 'Writer API',
        role: '扩展预留：草稿生成与扩写',
        status: writer.status,
        rawStatus: writer.rawStatus,
        usedInV1: false,
      },
      {
        id: 'Proofreader',
        label: 'Proofreader API',
        role: '扩展预留：语法与拼写校对',
        status: proofreader.status,
        rawStatus: proofreader.rawStatus,
        usedInV1: false,
      },
      {
        id: 'LanguageDetector',
        label: 'Language Detector API',
        role: '扩展预留：多语种高精度识别',
        status: detector.status,
        rawStatus: detector.rawStatus,
        usedInV1: false,
      },
    ];
  }

  private async getOrCreateBaseSession(
    profileKey: string,
    systemPrompt: string,
    temperature: number,
    topK: number,
  ): Promise<{ session: LanguageModelSession; isLegacy: boolean }> {
    const resolved = resolvePromptAPI();
    if (!resolved) {
      throw new LocalAIError(
        'UNAVAILABLE',
        '当前 Chrome 未暴露内置 LanguageModel（Prompt API）。',
        '请确认 Chrome 版本 >= 138，并在 chrome://flags 中开启 #prompt-api-for-gemini-nano 与 #optimization-guide-on-device-model。',
      );
    }

    const existing = this.basePool.get(profileKey);
    if (existing) {
      existing.lastUsedAt = Date.now();
      return { session: existing.session, isLegacy: resolved.isLegacy };
    }

    const inflight = this.inflightCreations.get(profileKey);
    if (inflight) {
      const session = await inflight;
      return { session, isLegacy: resolved.isLegacy };
    }

    const creationPromise = (async () => {
      const availability = await probeGenericAPI(resolved.api);
      if (availability.status === 'unavailable' || availability.status === 'unsupported') {
        throw new LocalAIError(
          'UNAVAILABLE',
          '本地 Gemini Nano 模型当前不可用。',
          '请在 chrome://on-device-internals 检查模型状态，或确认 chrome://flags/#prompt-api-for-gemini-nano 已设为 Enabled。',
        );
      }
      if (availability.status === 'downloadable' || availability.status === 'downloading') {
        throw new LocalAIError(
          'DOWNLOAD_REQUIRED',
          '本地 Gemini Nano 正在下载或尚未完成初始化。',
          '请打开 chrome://components 检查 "Optimization Guide On Device Model"，或在弹窗中点击触发初始化。',
        );
      }

      const createOptions: LanguageModelCreateOptions = resolved.isLegacy
        ? {
            systemPrompt,
            temperature,
            topK,
          }
        : {
            initialPrompts: [{ role: 'system', content: systemPrompt }],
            temperature,
            topK,
          };

      const session = await resolved.api.create(createOptions);
      this.evictIfNeeded();
      this.basePool.set(profileKey, { session, lastUsedAt: Date.now() });
      return session;
    })();

    this.inflightCreations.set(profileKey, creationPromise);
    try {
      const session = await creationPromise;
      return { session, isLegacy: resolved.isLegacy };
    } finally {
      this.inflightCreations.delete(profileKey);
    }
  }

  private evictIfNeeded(): void {
    if (this.basePool.size < MAX_POOLED_BASE_SESSIONS) return;
    let oldestKey: string | undefined;
    let oldestTime = Infinity;
    for (const [key, entry] of this.basePool.entries()) {
      if (entry.lastUsedAt < oldestTime) {
        oldestTime = entry.lastUsedAt;
        oldestKey = key;
      }
    }
    if (oldestKey) {
      try {
        this.basePool.get(oldestKey)?.session.destroy();
      } catch {
        // Ignore cleanup error
      }
      this.basePool.delete(oldestKey);
    }
  }

  /**
   * Executes a streaming Prompt API call using a freshly cloned session from our pre-warmed pool.
   */
  async streamPrompt(params: {
    profileKey: string;
    systemPrompt: string;
    userPrompt: string;
    temperature?: number;
    topK?: number;
    responseConstraint?: Record<string, unknown>;
    signal?: AbortSignal;
    onChunk: (fullText: string) => void;
  }): Promise<string> {
    const temperature = params.temperature ?? 0.25;
    const topK = params.topK ?? 3;

    const { session: baseSession, isLegacy } = await this.getOrCreateBaseSession(
      params.profileKey,
      params.systemPrompt,
      temperature,
      topK,
    );

    if (params.signal?.aborted) {
      throw new LocalAIError('ABORTED', '请求已取消');
    }

    let workingSession: LanguageModelSession;
    try {
      workingSession = await baseSession.clone({ signal: params.signal });
    } catch {
      // Base session may have been invalidated by browser memory pressure — recreate cleanly
      this.invalidateProfile(params.profileKey);
      const fresh = await this.getOrCreateBaseSession(
        params.profileKey,
        params.systemPrompt,
        temperature,
        topK,
      );
      workingSession = await fresh.session.clone({ signal: params.signal });
    }

    const runStream = async (useConstraint: boolean): Promise<string> => {
      const promptOptions: LanguageModelPromptOptions = {
        signal: params.signal,
      };
      if (useConstraint && params.responseConstraint) {
        promptOptions.responseConstraint = params.responseConstraint;
      }

      const stream = workingSession.promptStreaming(params.userPrompt, promptOptions);
      let accumulated = '';
      for await (const chunk of stream) {
        if (params.signal?.aborted) {
          throw new LocalAIError('ABORTED', '请求已取消');
        }
        accumulated = mergeStreamChunk(accumulated, chunk, isLegacy);
        params.onChunk(accumulated);
      }
      return accumulated.trim();
    };

    try {
      try {
        return await runStream(Boolean(params.responseConstraint));
      } catch (err) {
        if (params.signal?.aborted || (err instanceof LocalAIError && err.code === 'ABORTED')) {
          throw new LocalAIError('ABORTED', '请求已取消');
        }
        // If structured responseConstraint isn't supported in this Chrome build, retry smoothly without it
        if (params.responseConstraint) {
          return await runStream(false);
        }
        throw err;
      }
    } catch (err) {
      if (err instanceof LocalAIError) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      if (params.signal?.aborted || msg.toLowerCase().includes('abort')) {
        throw new LocalAIError('ABORTED', '请求已取消');
      }
      throw new LocalAIError(
        'RUNTIME_ERROR',
        `本地模型执行失败：${msg}`,
        '可打开侧边栏的「本地 AI 诊断」检查模型运行状态。',
      );
    } finally {
      try {
        workingSession.destroy();
      } catch {
        // Ignore cleanup error
      }
    }
  }

  /**
   * Attempts native Chrome Built-in Summarizer API.
   * Returns null if unavailable so the caller can gracefully fall back to Gemini Nano Prompt API.
   */
  async tryNativeSummarizeStreaming(params: {
    text: string;
    style: SummaryStyle;
    context?: string;
    signal?: AbortSignal;
    onChunk: (fullText: string) => void;
  }): Promise<string | null> {
    const resolved = resolveSummarizerAPI();
    if (!resolved) return null;

    const options: SummarizerCreateOptions = {
      type: params.style,
      format: 'markdown',
      length: params.style === 'headline' ? 'short' : 'medium',
      sharedContext: params.context,
    };

    const probe = await probeGenericAPI(resolved.api, options as unknown as Record<string, unknown>);
    if (probe.status !== 'available') {
      return null;
    }

    const summarizer = await resolved.api.create({
      ...options,
      signal: params.signal,
    });

    try {
      const stream = summarizer.summarizeStreaming(params.text, {
        context: params.context,
        signal: params.signal,
      });
      let accumulated = '';
      for await (const chunk of stream) {
        if (params.signal?.aborted) {
          throw new LocalAIError('ABORTED', '请求已取消');
        }
        accumulated = mergeStreamChunk(accumulated, chunk, resolved.isLegacy);
        params.onChunk(accumulated);
      }
      return accumulated.trim();
    } finally {
      try {
        summarizer.destroy();
      } catch {
        // Ignore cleanup error
      }
    }
  }

  async runQuickBenchmark(): Promise<{ elapsedMs: number; sample: string }> {
    const start = performance.now();
    const sample = await this.streamPrompt({
      profileKey: 'benchmark',
      systemPrompt: 'Translate the English phrase into natural Chinese. Output only the translation.',
      userPrompt: 'Built for clarity.',
      temperature: 0.1,
      topK: 1,
      onChunk: () => {},
    });
    return {
      elapsedMs: Math.round(performance.now() - start),
      sample,
    };
  }

  invalidateProfile(profileKey: string): void {
    const entry = this.basePool.get(profileKey);
    if (entry) {
      try {
        entry.session.destroy();
      } catch {
        // Ignore cleanup error
      }
      this.basePool.delete(profileKey);
    }
  }

  disposeAll(): void {
    for (const entry of this.basePool.values()) {
      try {
        entry.session.destroy();
      } catch {
        // Ignore cleanup error
      }
    }
    this.basePool.clear();
  }
}

export const chromeAIRuntime = new ChromeAIRuntime();

/**
 * Chrome Built-in AI API type declarations (Chrome 138–159+ standard + legacy ai.* fallbacks).
 * Explicitly omits Chrome's NMT Translator API by product design — Gloss uses generative
 * LanguageModel (Gemini Nano) and task-specific APIs (Summarizer, Writer, Rewriter, Proofreader).
 */

export type ChromeAIAvailability =
  | 'available'
  | 'readily'
  | 'downloadable'
  | 'after-download'
  | 'downloading'
  | 'unavailable'
  | 'no';

export interface AIDownloadProgressEvent extends Event {
  readonly loaded: number;
  readonly total?: number;
}

export interface AICreateMonitor extends EventTarget {
  addEventListener(
    type: 'downloadprogress',
    listener: (event: AIDownloadProgressEvent) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
}

export interface LanguageModelMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LanguageModelCreateOptions {
  temperature?: number;
  topK?: number;
  signal?: AbortSignal;
  initialPrompts?: LanguageModelMessage[];
  systemPrompt?: string;
  expectedInputs?: Array<{ type: 'text' | 'image' | 'audio'; languages?: string[] }>;
  expectedOutputs?: Array<{ type: 'text'; languages?: string[] }>;
  monitor?: (monitor: AICreateMonitor) => void;
}

export interface LanguageModelPromptOptions {
  signal?: AbortSignal;
  responseConstraint?: Record<string, unknown> | RegExp;
  omitResponseConstraintInput?: boolean;
}

export interface LanguageModelSession {
  prompt(input: string | LanguageModelMessage[], options?: LanguageModelPromptOptions): Promise<string>;
  promptStreaming(
    input: string | LanguageModelMessage[],
    options?: LanguageModelPromptOptions,
  ): ReadableStream<string> & AsyncIterable<string>;
  clone(options?: { signal?: AbortSignal }): Promise<LanguageModelSession>;
  destroy(): void;
  readonly inputUsage?: number;
  readonly inputQuota?: number;
}

export interface LanguageModelStatic {
  availability(options?: LanguageModelCreateOptions): Promise<ChromeAIAvailability>;
  create(options?: LanguageModelCreateOptions): Promise<LanguageModelSession>;
  params?(): Promise<{
    defaultTopK: number;
    maxTopK: number;
    defaultTemperature: number;
    maxTemperature: number;
  }>;
}

export interface SummarizerCreateOptions {
  sharedContext?: string;
  type?: 'key-points' | 'tldr' | 'teaser' | 'headline';
  format?: 'markdown' | 'plain-text';
  length?: 'short' | 'medium' | 'long';
  signal?: AbortSignal;
  monitor?: (monitor: AICreateMonitor) => void;
}

export interface SummarizerSession {
  summarize(input: string, options?: { context?: string; signal?: AbortSignal }): Promise<string>;
  summarizeStreaming(
    input: string,
    options?: { context?: string; signal?: AbortSignal },
  ): ReadableStream<string> & AsyncIterable<string>;
  destroy(): void;
}

export interface SummarizerStatic {
  availability(options?: SummarizerCreateOptions): Promise<ChromeAIAvailability>;
  create(options?: SummarizerCreateOptions): Promise<SummarizerSession>;
}

export interface GenericBuiltInAIStatic {
  availability?(options?: Record<string, unknown>): Promise<ChromeAIAvailability>;
  capabilities?(): Promise<{ available: ChromeAIAvailability }>;
}

declare global {
  // Modern Chrome 138+ top-level globals (available in window & extension service workers)
  // eslint-disable-next-line no-var
  var LanguageModel: LanguageModelStatic | undefined;
  // eslint-disable-next-line no-var
  var Summarizer: SummarizerStatic | undefined;
  // eslint-disable-next-line no-var
  var Writer: GenericBuiltInAIStatic | undefined;
  // eslint-disable-next-line no-var
  var Rewriter: GenericBuiltInAIStatic | undefined;
  // eslint-disable-next-line no-var
  var Proofreader: GenericBuiltInAIStatic | undefined;
  // eslint-disable-next-line no-var
  var LanguageDetector: GenericBuiltInAIStatic | undefined;

  // Legacy Chrome Canary namespace fallback
  // eslint-disable-next-line no-var
  var ai:
    | {
        languageModel?: LanguageModelStatic & {
          capabilities?: () => Promise<{ available: ChromeAIAvailability }>;
        };
        summarizer?: SummarizerStatic & {
          capabilities?: () => Promise<{ available: ChromeAIAvailability }>;
        };
        writer?: GenericBuiltInAIStatic;
        rewriter?: GenericBuiltInAIStatic;
        languageDetector?: GenericBuiltInAIStatic;
      }
    | undefined;
}

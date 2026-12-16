export type CapabilityId = 'translate' | 'dictionary' | 'summarize' | 'outline';

export type ProviderId = 'openai-compatible' | 'ollama' | 'chrome-nano';

export type TranslationDirection = 'auto' | 'en-to-zh' | 'zh-to-en';
export type ResolvedDirection = 'en-to-zh' | 'zh-to-en';
export type ToneStyle = 'natural' | 'technical' | 'concise';
export type SummaryStyle = 'key-points' | 'tldr' | 'headline';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface OpenAICompatibleConfig {
  presetId: string;
  label: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface LocalOllamaConfig {
  presetId: 'ollama' | 'lmstudio';
  baseUrl: string;
  model: string;
}

export interface OpenAIPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  placeholderKey: string;
}

export const OPENAI_PRESETS: OpenAIPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    placeholderKey: 'sk-...',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    placeholderKey: 'sk-proj-...',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    placeholderKey: 'AIza...',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    placeholderKey: 'sk-or-...',
  },
  {
    id: 'custom',
    label: '自定义',
    baseUrl: '',
    defaultModel: '',
    placeholderKey: 'sk-...',
  },
];

export const LOCAL_SERVER_PRESETS: Array<{
  id: 'ollama' | 'lmstudio';
  label: string;
  baseUrl: string;
  defaultModel: string;
}> = [
  {
    id: 'ollama',
    label: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
  },
];

export interface DictionaryDefinition {
  pos: string;
  meanings: string[];
}

export interface DictionaryExample {
  en: string;
  zh: string;
}

export interface DictionaryEntry {
  word: string;
  phonetic?: string;
  contextMeaning?: string;
  definitions: DictionaryDefinition[];
  examples: DictionaryExample[];
  synonyms?: string[];
}

export interface ExecutionRequest {
  requestId: string;
  /** 'auto' automatically picks dictionary vs translate based on input length/shape */
  capability: CapabilityId | 'auto';
  text: string;
  contextSentence?: string;
  pageTitle?: string;
  direction?: TranslationDirection;
  tone?: ToneStyle;
  summaryStyle?: SummaryStyle;
  providerOverride?: ProviderId;
  bypassCache?: boolean;
}

export type StreamEngineTag =
  | 'openai-compatible'
  | 'ollama'
  | 'gemini-nano'
  | 'chrome-summarizer'
  | 'local-cache';

export type PortServerEvent =
  | {
      type: 'started';
      requestId: string;
      resolvedCapability: CapabilityId;
      resolvedDirection?: ResolvedDirection;
      engine: StreamEngineTag;
      engineLabel?: string;
      fromCache?: boolean;
    }
  | {
      type: 'chunk';
      requestId: string;
      resolvedCapability: CapabilityId;
      text: string;
      dictionary?: Partial<DictionaryEntry>;
    }
  | {
      type: 'done';
      requestId: string;
      resolvedCapability: CapabilityId;
      resolvedDirection?: ResolvedDirection;
      text: string;
      dictionary?: DictionaryEntry;
      engine: StreamEngineTag;
      engineLabel?: string;
      elapsedMs: number;
      fromCache?: boolean;
    }
  | {
      type: 'error';
      requestId: string;
      code:
        | 'UNAVAILABLE'
        | 'DOWNLOAD_REQUIRED'
        | 'CONFIG_REQUIRED'
        | 'ABORTED'
        | 'EMPTY_INPUT'
        | 'RUNTIME_ERROR';
      message: string;
      hint?: string;
    };

export type PortClientMessage =
  | { type: 'execute'; payload: ExecutionRequest }
  | { type: 'cancel'; requestId: string };

export type NormalizedAPIStatus =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable'
  | 'unsupported';

export interface BuiltInAPIProbe {
  id: 'LanguageModel' | 'Summarizer' | 'Writer' | 'Rewriter' | 'Proofreader' | 'LanguageDetector';
  label: string;
  role: string;
  status: NormalizedAPIStatus;
  rawStatus?: string;
  errorDetail?: string;
  usedInV1: boolean;
}

export interface DiagnosticsReport {
  timestamp: number;
  apis: BuiltInAPIProbe[];
  activePools: number;
  cacheEntries: number;
  benchmarkMs?: number;
  benchmarkSample?: string;
}

export interface ProviderTestResult {
  ok: boolean;
  elapsedMs: number;
  sample?: string;
  error?: string;
  hint?: string;
}

export interface VocabItem {
  id: string;
  word: string;
  phonetic?: string;
  summary: string;
  capability: CapabilityId;
  contextSentence?: string;
  pageUrl?: string;
  pageTitle?: string;
  dictionary?: DictionaryEntry;
  translation?: string;
  createdAt: number;
}

export interface UserSettings {
  theme: ThemePreference;
  activeProvider: ProviderId;
  openai: OpenAICompatibleConfig;
  ollama: LocalOllamaConfig;
  autoFallbackToByok: boolean;
  defaultTone: ToneStyle;
  defaultSummaryStyle: SummaryStyle;
  altDoubleClickLookup: boolean;
  contextAwareLookup: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'system',
  activeProvider: 'openai-compatible',
  openai: {
    presetId: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
  },
  ollama: {
    presetId: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
  },
  autoFallbackToByok: true,
  defaultTone: 'natural',
  defaultSummaryStyle: 'key-points',
  altDoubleClickLookup: false,
  contextAwareLookup: true,
};

export interface PendingSidePanelTask {
  text: string;
  capability: CapabilityId | 'auto';
  contextSentence?: string;
  pageTitle?: string;
  openTab?: 'workbench' | 'vocab' | 'settings';
  timestamp: number;
}

export interface ContentTriggerMessage {
  type: 'GLOSS_TRIGGER';
  capability: CapabilityId | 'auto';
  text?: string;
  source?: 'selection' | 'page';
}

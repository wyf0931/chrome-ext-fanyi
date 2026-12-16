export type CapabilityId = 'translate' | 'dictionary' | 'summarize' | 'outline';

export type TranslationDirection = 'auto' | 'en-to-zh' | 'zh-to-en';
export type ResolvedDirection = 'en-to-zh' | 'zh-to-en';
export type ToneStyle = 'natural' | 'technical' | 'concise';
export type SummaryStyle = 'key-points' | 'tldr' | 'headline';
export type ThemePreference = 'system' | 'light' | 'dark';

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
  bypassCache?: boolean;
}

export type StreamEngineTag = 'gemini-nano' | 'chrome-summarizer' | 'local-cache';

export type PortServerEvent =
  | {
      type: 'started';
      requestId: string;
      resolvedCapability: CapabilityId;
      resolvedDirection?: ResolvedDirection;
      engine: StreamEngineTag;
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
      elapsedMs: number;
      fromCache?: boolean;
    }
  | {
      type: 'error';
      requestId: string;
      code: 'UNAVAILABLE' | 'DOWNLOAD_REQUIRED' | 'ABORTED' | 'EMPTY_INPUT' | 'RUNTIME_ERROR';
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
  defaultTone: ToneStyle;
  defaultSummaryStyle: SummaryStyle;
  altDoubleClickLookup: boolean;
  contextAwareLookup: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'system',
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
  timestamp: number;
}

export interface ContentTriggerMessage {
  type: 'GLOSS_TRIGGER';
  capability: CapabilityId | 'auto';
  text?: string;
  source?: 'selection' | 'page';
}

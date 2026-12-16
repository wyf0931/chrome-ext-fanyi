import {
  DEFAULT_SETTINGS,
  type CapabilityId,
  type DictionaryEntry,
  type PendingSidePanelTask,
  type ResolvedDirection,
  type UserSettings,
  type VocabItem,
} from './types';

const KEYS = {
  SETTINGS: 'gloss_settings_v1',
  VOCAB: 'gloss_vocab_v1',
  CACHE: 'gloss_cache_v1',
  PENDING_PANEL: 'gloss_pending_sidepanel_v1',
} as const;

const MAX_CACHE_ENTRIES = 160;
const MAX_VOCAB_ITEMS = 500;

export interface CachedResult {
  key: string;
  capability: CapabilityId;
  resolvedDirection?: ResolvedDirection;
  text: string;
  dictionary?: DictionaryEntry;
  updatedAt: number;
}

const memoryCache = new Map<string, CachedResult>();
let cacheHydrated = false;

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);
}

export async function getSettings(): Promise<UserSettings> {
  if (!hasChromeStorage()) {
    return {
      ...DEFAULT_SETTINGS,
      openai: { ...DEFAULT_SETTINGS.openai },
      ollama: { ...DEFAULT_SETTINGS.ollama },
    };
  }
  const result = await chrome.storage.local.get(KEYS.SETTINGS);
  const stored = result[KEYS.SETTINGS] as Partial<UserSettings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    openai: { ...DEFAULT_SETTINGS.openai, ...(stored?.openai ?? {}) },
    ollama: { ...DEFAULT_SETTINGS.ollama, ...(stored?.ollama ?? {}) },
  };
}

export async function updateSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  const current = await getSettings();
  const next: UserSettings = {
    ...current,
    ...patch,
    openai: patch.openai ? { ...current.openai, ...patch.openai } : current.openai,
    ollama: patch.ollama ? { ...current.ollama, ...patch.ollama } : current.ollama,
  };
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [KEYS.SETTINGS]: next });
  }
  return next;
}

export function buildCacheKey(parts: Record<string, string | undefined>): string {
  return Object.entries(parts)
    .filter(([, value]) => value !== undefined && value !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v!.trim().toLowerCase()}`)
    .join('|');
}

async function hydrateCache(): Promise<void> {
  if (cacheHydrated) return;
  cacheHydrated = true;
  if (!hasChromeStorage()) return;
  const result = await chrome.storage.local.get(KEYS.CACHE);
  const list = result[KEYS.CACHE] as CachedResult[] | undefined;
  if (Array.isArray(list)) {
    for (const item of list) {
      if (item && typeof item.key === 'string') {
        memoryCache.set(item.key, item);
      }
    }
  }
}

export async function getCachedResult(key: string): Promise<CachedResult | undefined> {
  await hydrateCache();
  const found = memoryCache.get(key);
  if (!found) return undefined;
  // Touch LRU order
  memoryCache.delete(key);
  found.updatedAt = Date.now();
  memoryCache.set(key, found);
  return found;
}

export async function setCachedResult(entry: CachedResult): Promise<void> {
  await hydrateCache();
  memoryCache.delete(entry.key);
  memoryCache.set(entry.key, entry);

  while (memoryCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
    else break;
  }

  if (hasChromeStorage()) {
    await chrome.storage.local.set({
      [KEYS.CACHE]: Array.from(memoryCache.values()),
    });
  }
}

export async function getCacheSize(): Promise<number> {
  await hydrateCache();
  return memoryCache.size;
}

export async function clearCache(): Promise<void> {
  memoryCache.clear();
  cacheHydrated = true;
  if (hasChromeStorage()) {
    await chrome.storage.local.remove(KEYS.CACHE);
  }
}

export async function listVocab(): Promise<VocabItem[]> {
  if (!hasChromeStorage()) return [];
  const result = await chrome.storage.local.get(KEYS.VOCAB);
  const items = result[KEYS.VOCAB] as VocabItem[] | undefined;
  return Array.isArray(items) ? items : [];
}

export async function saveVocabItem(item: Omit<VocabItem, 'id' | 'createdAt'>): Promise<VocabItem[]> {
  const existing = await listVocab();
  const normalizedWord = item.word.trim().toLowerCase();
  const filtered = existing.filter(
    (x) => !(x.word.trim().toLowerCase() === normalizedWord && x.capability === item.capability),
  );
  const created: VocabItem = {
    ...item,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
  };
  const next = [created, ...filtered].slice(0, MAX_VOCAB_ITEMS);
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [KEYS.VOCAB]: next });
  }
  return next;
}

export async function removeVocabItem(id: string): Promise<VocabItem[]> {
  const existing = await listVocab();
  const next = existing.filter((x) => x.id !== id);
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [KEYS.VOCAB]: next });
  }
  return next;
}

export function exportVocabAsMarkdown(items: VocabItem[]): string {
  const lines = ['# Gloss 生词与收藏本', ''];
  for (const item of items) {
    const phonetic = item.phonetic ? ` \`${item.phonetic}\`` : '';
    lines.push(`## ${item.word}${phonetic}`);
    lines.push('');
    lines.push(item.summary);
    if (item.contextSentence) {
      lines.push('');
      lines.push(`> 语境：${item.contextSentence}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export async function setPendingSidePanelTask(task: PendingSidePanelTask): Promise<void> {
  if (!hasChromeStorage()) return;
  await chrome.storage.local.set({ [KEYS.PENDING_PANEL]: task });
}

export async function consumePendingSidePanelTask(): Promise<PendingSidePanelTask | undefined> {
  if (!hasChromeStorage()) return undefined;
  const result = await chrome.storage.local.get(KEYS.PENDING_PANEL);
  const task = result[KEYS.PENDING_PANEL] as PendingSidePanelTask | undefined;
  if (task) {
    await chrome.storage.local.remove(KEYS.PENDING_PANEL);
  }
  return task;
}

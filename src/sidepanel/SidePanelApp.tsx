import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bookmark,
  Check,
  CornerDownLeft,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  discoverModels,
  testOpenAICompatibleConnection,
} from '../core/ai/openai-client';
import { MODE_TAB_CAPABILITIES } from '../core/capabilities/registry';
import {
  clearRemoteCache,
  fetchDiagnostics,
  speakOffline,
} from '../core/client';
import {
  consumePendingSidePanelTask,
  exportVocabAsMarkdown,
  getSettings,
  listVocab,
  removeVocabItem,
  saveVocabItem,
  updateSettings,
} from '../core/storage';
import {
  LOCAL_SERVER_PRESETS,
  OPENAI_PRESETS,
  type CapabilityId,
  type DiagnosticsReport,
  type NormalizedAPIStatus,
  type ProviderId,
  type ProviderTestResult,
  type SummaryStyle,
  type ThemePreference,
  type ToneStyle,
  type UserSettings,
  type VocabItem,
} from '../core/types';
import { ResultSurface } from '../ui/ResultSurface';
import { useGlossExecution } from '../ui/useGlossExecution';

type PanelTab = 'workbench' | 'vocab' | 'settings';
type WorkbenchMode = 'translate' | 'summarize' | 'outline';

export const SidePanelApp: React.FC = () => {
  const [tab, setTab] = useState<PanelTab>('workbench');
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [mode, setMode] = useState<WorkbenchMode>('translate');
  const [input, setInput] = useState('');
  const [submittedText, setSubmittedText] = useState('');
  const [tone, setTone] = useState<ToneStyle>('natural');
  const [summaryStyle, setSummaryStyle] = useState<SummaryStyle>('key-points');
  const [vocab, setVocab] = useState<VocabItem[]>([]);
  const [vocabQuery, setVocabQuery] = useState('');

  // Engine setup states
  const [showKey, setShowKey] = useState(false);
  const [discoveredOpenAIModels, setDiscoveredOpenAIModels] = useState<string[]>([]);
  const [discoveredLocalModels, setDiscoveredLocalModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testingProvider, setTestingProvider] = useState(false);
  const [providerTestResult, setProviderTestResult] = useState<ProviderTestResult | null>(null);

  // Chrome Built-in AI Diagnostics
  const [diagnostics, setDiagnostics] = useState<DiagnosticsReport | null>(null);
  const [testingBench, setTestingBench] = useState(false);
  const [cacheCleared, setCacheCleared] = useState(false);

  const { state, execute } = useGlossExecution();

  const loadDiagnostics = useCallback(async (runBenchmark = false) => {
    if (runBenchmark) setTestingBench(true);
    try {
      const report = await fetchDiagnostics(runBenchmark);
      setDiagnostics(report);
    } finally {
      if (runBenchmark) setTestingBench(false);
    }
  }, []);

  useEffect(() => {
    void getSettings().then((s) => {
      setSettings(s);
      setTone(s.defaultTone);
      setSummaryStyle(s.defaultSummaryStyle);
      document.documentElement.setAttribute('data-theme', s.theme);
    });
    void listVocab().then(setVocab);
    void loadDiagnostics(false);

    const applyPendingTask = () => {
      void consumePendingSidePanelTask().then((task) => {
        if (!task) return;
        if (task.openTab) {
          setTab(task.openTab);
        }
        if (!task.text) return;
        setTab('workbench');
        setInput(task.text);
        setSubmittedText(task.text);
        const nextMode: WorkbenchMode =
          task.capability === 'summarize' || task.capability === 'outline'
            ? task.capability
            : 'translate';
        setMode(nextMode);
        execute({
          text: task.text,
          capability: task.capability,
          contextSentence: task.contextSentence,
          pageTitle: task.pageTitle,
        });
      });
    };

    applyPendingTask();

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area === 'local' && changes.gloss_pending_sidepanel_v1?.newValue) {
        applyPendingTask();
      }
      if (area === 'local' && changes.gloss_settings_v1?.newValue) {
        void getSettings().then(setSettings);
      }
    };

    chrome.storage?.onChanged?.addListener(handleStorageChange);
    return () => {
      chrome.storage?.onChanged?.removeListener(handleStorageChange);
    };
  }, [execute, loadDiagnostics]);

  const runAction = useCallback(
    (overrides?: {
      text?: string;
      capability?: CapabilityId | 'auto';
      tone?: ToneStyle;
      summaryStyle?: SummaryStyle;
      bypassCache?: boolean;
    }) => {
      const targetText = (overrides?.text ?? input).trim();
      if (!targetText) return;
      setSubmittedText(targetText);
      execute({
        text: targetText,
        capability: overrides?.capability ?? (mode === 'translate' ? 'auto' : mode),
        tone: overrides?.tone ?? tone,
        summaryStyle: overrides?.summaryStyle ?? summaryStyle,
        bypassCache: overrides?.bypassCache,
      });
    },
    [input, mode, tone, summaryStyle, execute],
  );

  const filteredVocab = useMemo(() => {
    const q = vocabQuery.trim().toLowerCase();
    if (!q) return vocab;
    return vocab.filter(
      (item) =>
        item.word.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        (item.contextSentence?.toLowerCase().includes(q) ?? false),
    );
  }, [vocab, vocabQuery]);

  const currentSavedItem = useMemo(() => {
    if (!submittedText || !state.resolvedCapability) return undefined;
    const norm = submittedText.trim().toLowerCase();
    return vocab.find(
      (v) =>
        v.word.trim().toLowerCase() === norm && v.capability === state.resolvedCapability,
    );
  }, [vocab, submittedText, state.resolvedCapability]);

  const handleToggleSave = async () => {
    if (!submittedText || !state.resolvedCapability) return;
    if (currentSavedItem) {
      setVocab(await removeVocabItem(currentSavedItem.id));
      return;
    }

    const summary =
      state.resolvedCapability === 'dictionary' && state.dictionary?.definitions?.length
        ? state.dictionary.definitions
            .map((d) => `${d.pos} ${d.meanings.join('；')}`)
            .join(' | ')
        : state.text.slice(0, 260);

    setVocab(
      await saveVocabItem({
        word: state.dictionary?.word || submittedText,
        phonetic: state.dictionary?.phonetic,
        summary,
        capability: state.resolvedCapability,
        dictionary:
          state.resolvedCapability === 'dictionary' && state.dictionary?.definitions
            ? (state.dictionary as VocabItem['dictionary'])
            : undefined,
        translation: state.text,
      }),
    );
  };

  const handlePatchSetting = async (patch: Partial<UserSettings>) => {
    const next = await updateSettings(patch);
    setSettings(next);
    if (patch.theme) {
      document.documentElement.setAttribute('data-theme', patch.theme);
    }
    if (patch.defaultTone) setTone(patch.defaultTone);
    if (patch.defaultSummaryStyle) setSummaryStyle(patch.defaultSummaryStyle);
  };

  const handleSelectOpenAIPreset = (presetId: string) => {
    if (!settings) return;
    const preset = OPENAI_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setProviderTestResult(null);
    setDiscoveredOpenAIModels([]);
    void handlePatchSetting({
      openai: {
        ...settings.openai,
        presetId: preset.id,
        label: preset.label,
        baseUrl: preset.id === 'custom' ? settings.openai.baseUrl : preset.baseUrl,
        model: preset.id === 'custom' ? settings.openai.model : preset.defaultModel,
      },
    });
  };

  const handleSelectLocalPreset = (presetId: 'ollama' | 'lmstudio') => {
    if (!settings) return;
    const preset = LOCAL_SERVER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setProviderTestResult(null);
    setDiscoveredLocalModels([]);
    void handlePatchSetting({
      ollama: {
        presetId: preset.id,
        baseUrl: preset.baseUrl,
        model: preset.defaultModel,
      },
    });
  };

  const handleFetchModels = async (target: 'openai' | 'ollama') => {
    if (!settings) return;
    setFetchingModels(true);
    setProviderTestResult(null);
    try {
      if (target === 'openai') {
        const list = await discoverModels({
          baseUrl: settings.openai.baseUrl,
          apiKey: settings.openai.apiKey,
          isOllama: false,
        });
        setDiscoveredOpenAIModels(list);
        if (list.length === 0) {
          setProviderTestResult({
            ok: false,
            elapsedMs: 0,
            error: '未获取到模型列表（部分服务商不开放 /models 接口，可直接手动填写模型名）。',
          });
        }
      } else {
        const list = await discoverModels({
          baseUrl: settings.ollama.baseUrl,
          isOllama: true,
        });
        setDiscoveredLocalModels(list);
        if (list.length > 0 && !list.includes(settings.ollama.model)) {
          void handlePatchSetting({
            ollama: { ...settings.ollama, model: list[0] },
          });
        } else if (list.length === 0) {
          setProviderTestResult({
            ok: false,
            elapsedMs: 0,
            error: '未发现正在运行的本机模型。',
            hint: '请确认 Ollama / LM Studio 已启动；如使用 Ollama 并遇到 403，请设置 OLLAMA_ORIGINS="*"。',
          });
        }
      }
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestProvider = async (target: 'openai' | 'ollama') => {
    if (!settings) return;
    setTestingProvider(true);
    setProviderTestResult(null);
    try {
      const res =
        target === 'openai'
          ? await testOpenAICompatibleConnection({
              baseUrl: settings.openai.baseUrl,
              apiKey: settings.openai.apiKey,
              model: settings.openai.model,
              isLocalServer: false,
            })
          : await testOpenAICompatibleConnection({
              baseUrl: settings.ollama.baseUrl,
              model: settings.ollama.model,
              isLocalServer: true,
            });
      setProviderTestResult(res);
    } finally {
      setTestingProvider(false);
    }
  };

  const handleExportMarkdown = () => {
    const md = exportVocabAsMarkdown(vocab);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gloss-vocab-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClearCache = async () => {
    await clearRemoteCache();
    setCacheCleared(true);
    await loadDiagnostics(false);
    setTimeout(() => setCacheCleared(false), 1600);
  };

  return (
    <div
      className={`gloss-root flex min-h-screen flex-col ${
        settings?.theme ? `gloss-theme-${settings.theme}` : 'gloss-theme-system'
      }`}
    >
      {/* Top Navigation */}
      <header
        className="sticky top-0 z-10 flex items-center justify-between px-4 py-3"
        style={{
          background: 'var(--gloss-bg)',
          borderBottom: '1px solid var(--gloss-border)',
        }}
      >
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ background: 'var(--gloss-ready)' }}
          />
          <span className="text-[14px] font-semibold tracking-tight">Gloss</span>
        </div>

        <nav
          className="flex items-center rounded-lg p-0.5"
          style={{ background: 'var(--gloss-bg-subtle)' }}
        >
          {(
            [
              { id: 'workbench', label: '工作台', icon: Sparkles },
              { id: 'vocab', label: `生词本 (${vocab.length})`, icon: Bookmark },
              { id: 'settings', label: '模型与设置', icon: SlidersHorizontal },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id === 'vocab') void listVocab().then(setVocab);
                  if (item.id === 'settings') void loadDiagnostics(false);
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 px-2.5 py-1 text-[11.5px] font-medium transition-all"
                style={{
                  background: active ? 'var(--gloss-bg)' : 'transparent',
                  color: active ? 'var(--gloss-ink)' : 'var(--gloss-ink-secondary)',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                <Icon size={12} strokeWidth={1.8} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Tab 1: Long-Form Workbench */}
      {tab === 'workbench' && (
        <main className="flex-1 space-y-4 p-4">
          <div className="flex items-center gap-1.5">
            {MODE_TAB_CAPABILITIES.map((cap) => {
              const active = mode === cap.id;
              return (
                <button
                  key={cap.id}
                  type="button"
                  onClick={() => {
                    const next = cap.id as WorkbenchMode;
                    setMode(next);
                    if (input.trim()) {
                      runAction({
                        text: input,
                        capability: next === 'translate' ? 'auto' : next,
                      });
                    }
                  }}
                  className="cursor-pointer rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors"
                  style={{
                    border: active
                      ? '1px solid var(--gloss-accent)'
                      : '1px solid var(--gloss-border)',
                    background: active ? 'var(--gloss-accent-soft)' : 'var(--gloss-bg)',
                    color: active ? 'var(--gloss-accent-ink)' : 'var(--gloss-ink-secondary)',
                  }}
                >
                  {cap.label}
                </button>
              );
            })}
          </div>

          <div
            className="rounded-xl"
            style={{
              background: 'var(--gloss-bg-subtle)',
              border: '1px solid var(--gloss-border)',
            }}
          >
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  runAction();
                }
              }}
              rows={5}
              placeholder="粘贴任意长段落、技术文章或单词，支持翻译、查词、提炼要点与生成大纲…"
              className="gloss-scroll block w-full resize-y border-0 bg-transparent px-3.5 pt-3 pb-2 text-[14px] leading-[1.65] outline-none"
              style={{ color: 'var(--gloss-ink)' }}
            />
            <div className="flex items-center justify-between px-3 pb-2.5">
              <span className="gloss-mono text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
                ⌘Enter 执行
              </span>
              <button
                type="button"
                disabled={!input.trim()}
                onClick={() => runAction()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 px-3 py-1 text-[12px] font-medium disabled:opacity-40"
                style={{ background: 'var(--gloss-accent)', color: '#ffffff' }}
              >
                <span>运行</span>
                <CornerDownLeft size={12} strokeWidth={2} />
              </button>
            </div>
          </div>

          <ResultSurface
            sourceText={submittedText}
            state={state}
            tone={tone}
            summaryStyle={summaryStyle}
            isSaved={Boolean(currentSavedItem)}
            onChangeTone={(nextTone) => {
              setTone(nextTone);
              runAction({ text: submittedText, capability: 'translate', tone: nextTone });
            }}
            onChangeSummaryStyle={(nextStyle) => {
              setSummaryStyle(nextStyle);
              runAction({ text: submittedText, capability: 'summarize', summaryStyle: nextStyle });
            }}
            onRegenerate={() =>
              runAction({
                text: submittedText,
                capability: state.resolvedCapability ?? 'auto',
                bypassCache: true,
              })
            }
            onRetry={() => runAction({ text: submittedText, bypassCache: true })}
            onToggleSave={() => void handleToggleSave()}
            onLookupWord={(word) => {
              setInput(word);
              setMode('translate');
              runAction({ text: word, capability: 'dictionary' });
            }}
            onSwitchToPassage={() => runAction({ text: submittedText, capability: 'translate' })}
            onOpenSettings={() => setTab('settings')}
          />
        </main>
      )}

      {/* Tab 2: Local Vocabulary Book */}
      {tab === 'vocab' && (
        <main className="flex-1 space-y-3.5 p-4">
          <div className="flex items-center gap-2">
            <div
              className="flex flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5"
              style={{
                background: 'var(--gloss-bg-subtle)',
                border: '1px solid var(--gloss-border)',
              }}
            >
              <Search size={13.5} style={{ color: 'var(--gloss-ink-muted)' }} />
              <input
                type="text"
                value={vocabQuery}
                onChange={(e) => setVocabQuery(e.target.value)}
                placeholder="搜索已收藏单词或译文…"
                className="w-full border-0 bg-transparent text-[13px] outline-none"
                style={{ color: 'var(--gloss-ink)' }}
              />
            </div>

            <button
              type="button"
              disabled={vocab.length === 0}
              onClick={handleExportMarkdown}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium disabled:opacity-40"
              style={{
                background: 'var(--gloss-bg)',
                border: '1px solid var(--gloss-border)',
                color: 'var(--gloss-ink)',
              }}
            >
              <Download size={13} strokeWidth={1.8} />
              <span>导出 MD</span>
            </button>
          </div>

          {filteredVocab.length === 0 ? (
            <div
              className="rounded-xl p-8 text-center text-[13px]"
              style={{
                background: 'var(--gloss-bg-subtle)',
                color: 'var(--gloss-ink-secondary)',
              }}
            >
              {vocab.length === 0
                ? '还没有收藏的词条。查词或翻译后点击书签图标即可保存到本地。'
                : '没有匹配的收藏条目。'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredVocab.map((item) => (
                <article
                  key={item.id}
                  className="space-y-1.5 rounded-xl p-3"
                  style={{
                    background: 'var(--gloss-bg)',
                    border: '1px solid var(--gloss-border)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="gloss-headword text-[16px] font-semibold">{item.word}</span>
                      {item.phonetic && (
                        <span
                          className="gloss-mono text-[11.5px]"
                          style={{ color: 'var(--gloss-ink-secondary)' }}
                        >
                          {item.phonetic}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => speakOffline(item.word)}
                        title="朗读"
                        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent"
                        style={{ color: 'var(--gloss-ink-secondary)' }}
                      >
                        <Volume2 size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeVocabItem(item.id).then(setVocab)}
                        title="删除"
                        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border-0 bg-transparent"
                        style={{ color: 'var(--gloss-ink-muted)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  <p
                    className="m-0 text-[13px] leading-relaxed"
                    style={{ color: 'var(--gloss-ink-secondary)' }}
                  >
                    {item.summary}
                  </p>

                  {item.contextSentence && (
                    <div
                      className="rounded-md px-2.5 py-1.5 text-[12px]"
                      style={{
                        background: 'var(--gloss-bg-subtle)',
                        color: 'var(--gloss-ink-muted)',
                      }}
                    >
                      语境：{item.contextSentence}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </main>
      )}

      {/* Tab 3: Multi-Engine Setup & Preferences */}
      {tab === 'settings' && settings && (
        <main className="flex-1 space-y-5 p-4">
          {/* Active Engine Selector */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="m-0 text-[13px] font-semibold">AI 推理引擎</h3>
              <span className="text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
                所有 Key 仅存于本机浏览器
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'openai-compatible',
                    title: 'OpenAI 兼容',
                    sub: 'BYOK 直连',
                    icon: Globe,
                  },
                  {
                    id: 'ollama',
                    title: '本机服务',
                    sub: 'Ollama / LM',
                    icon: HardDrive,
                  },
                  {
                    id: 'chrome-nano',
                    title: 'Chrome 内置',
                    sub: 'Gemini Nano',
                    icon: Cpu,
                  },
                ] as Array<{
                  id: ProviderId;
                  title: string;
                  sub: string;
                  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
                }>
              ).map((card) => {
                const Icon = card.icon;
                const active = settings.activeProvider === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setProviderTestResult(null);
                      void handlePatchSetting({ activeProvider: card.id });
                    }}
                    className="flex cursor-pointer flex-col items-start gap-1 rounded-xl p-2.5 text-left transition-colors"
                    style={{
                      background: active ? 'var(--gloss-accent-soft)' : 'var(--gloss-bg-subtle)',
                      border: active
                        ? '1.5px solid var(--gloss-accent)'
                        : '1px solid var(--gloss-border)',
                    }}
                  >
                    <Icon size={14} strokeWidth={1.8} />
                    <div className="text-[12px] font-semibold" style={{ color: 'var(--gloss-ink)' }}>
                      {card.title}
                    </div>
                    <div className="text-[10.5px]" style={{ color: 'var(--gloss-ink-secondary)' }}>
                      {card.sub}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Config Panel 1: OpenAI-Compatible BYOK */}
            {settings.activeProvider === 'openai-compatible' && (
              <div
                className="space-y-3 rounded-xl p-3.5"
                style={{
                  background: 'var(--gloss-bg-subtle)',
                  border: '1px solid var(--gloss-border)',
                }}
              >
                <div className="flex flex-wrap gap-1.5">
                  {OPENAI_PRESETS.map((preset) => {
                    const active = settings.openai.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectOpenAIPreset(preset.id)}
                        className="cursor-pointer rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors"
                        style={{
                          border: active
                            ? '1px solid var(--gloss-accent)'
                            : '1px solid var(--gloss-border)',
                          background: active ? 'var(--gloss-bg)' : 'transparent',
                          color: active ? 'var(--gloss-accent-ink)' : 'var(--gloss-ink-secondary)',
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <FieldLabel label="接口地址 (Base URL)">
                  <input
                    type="url"
                    value={settings.openai.baseUrl}
                    onChange={(e) =>
                      void handlePatchSetting({
                        openai: { ...settings.openai, baseUrl: e.target.value },
                      })
                    }
                    placeholder="https://api.deepseek.com/v1"
                    className="gloss-mono w-full rounded-lg px-2.5 py-1.5 text-[12px] outline-none"
                    style={{
                      background: 'var(--gloss-bg)',
                      border: '1px solid var(--gloss-border)',
                      color: 'var(--gloss-ink)',
                    }}
                  />
                </FieldLabel>

                <FieldLabel label="API Key（仅存本机，直连目标端点）">
                  <div className="relative flex items-center">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={settings.openai.apiKey}
                      onChange={(e) =>
                        void handlePatchSetting({
                          openai: { ...settings.openai, apiKey: e.target.value },
                        })
                      }
                      placeholder={
                        OPENAI_PRESETS.find((p) => p.id === settings.openai.presetId)
                          ?.placeholderKey ?? 'sk-...'
                      }
                      className="gloss-mono w-full rounded-lg py-1.5 pr-8 pl-2.5 text-[12px] outline-none"
                      style={{
                        background: 'var(--gloss-bg)',
                        border: '1px solid var(--gloss-border)',
                        color: 'var(--gloss-ink)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      className="absolute right-2 inline-flex cursor-pointer items-center border-0 bg-transparent p-0"
                      style={{ color: 'var(--gloss-ink-muted)' }}
                    >
                      {showKey ? <EyeOff size={13.5} /> : <Eye size={13.5} />}
                    </button>
                  </div>
                </FieldLabel>

                <FieldLabel label="模型 ID (Model)">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={settings.openai.model}
                      onChange={(e) =>
                        void handlePatchSetting({
                          openai: { ...settings.openai, model: e.target.value },
                        })
                      }
                      placeholder="deepseek-chat / gpt-4o-mini"
                      className="gloss-mono flex-1 rounded-lg px-2.5 py-1.5 text-[12px] outline-none"
                      style={{
                        background: 'var(--gloss-bg)',
                        border: '1px solid var(--gloss-border)',
                        color: 'var(--gloss-ink)',
                      }}
                    />
                    <button
                      type="button"
                      disabled={fetchingModels}
                      onClick={() => void handleFetchModels('openai')}
                      className="shrink-0 cursor-pointer rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium disabled:opacity-50"
                      style={{
                        background: 'var(--gloss-bg)',
                        border: '1px solid var(--gloss-border)',
                        color: 'var(--gloss-ink-secondary)',
                      }}
                    >
                      {fetchingModels ? '拉取中…' : '拉取模型'}
                    </button>
                  </div>
                </FieldLabel>

                {discoveredOpenAIModels.length > 0 && (
                  <div className="gloss-scroll flex max-h-24 flex-wrap gap-1 overflow-y-auto pt-0.5">
                    {discoveredOpenAIModels.slice(0, 30).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          void handlePatchSetting({
                            openai: { ...settings.openai, model: m },
                          })
                        }
                        className="gloss-mono cursor-pointer rounded px-1.5 py-0.5 text-[11px]"
                        style={{
                          background:
                            settings.openai.model === m
                              ? 'var(--gloss-accent-soft)'
                              : 'var(--gloss-bg)',
                          border: '1px solid var(--gloss-border)',
                          color:
                            settings.openai.model === m
                              ? 'var(--gloss-accent-ink)'
                              : 'var(--gloss-ink-secondary)',
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
                    标准 OpenAI `/chat/completions` 流式协议
                  </span>
                  <button
                    type="button"
                    disabled={testingProvider}
                    onClick={() => void handleTestProvider('openai')}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 px-3 py-1.5 text-[12px] font-medium disabled:opacity-50"
                    style={{ background: 'var(--gloss-accent)', color: '#ffffff' }}
                  >
                    <RefreshCw size={12} className={testingProvider ? 'animate-spin' : ''} />
                    <span>{testingProvider ? '测试中…' : '测试连接'}</span>
                  </button>
                </div>

                {providerTestResult && <ProviderTestBanner result={providerTestResult} />}
              </div>
            )}

            {/* Config Panel 2: Local Ollama / LM Studio */}
            {settings.activeProvider === 'ollama' && (
              <div
                className="space-y-3 rounded-xl p-3.5"
                style={{
                  background: 'var(--gloss-bg-subtle)',
                  border: '1px solid var(--gloss-border)',
                }}
              >
                <div className="flex gap-1.5">
                  {LOCAL_SERVER_PRESETS.map((preset) => {
                    const active = settings.ollama.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectLocalPreset(preset.id)}
                        className="cursor-pointer rounded-md px-2.5 py-1 text-[11.5px] font-medium"
                        style={{
                          border: active
                            ? '1px solid var(--gloss-accent)'
                            : '1px solid var(--gloss-border)',
                          background: active ? 'var(--gloss-bg)' : 'transparent',
                          color: active ? 'var(--gloss-accent-ink)' : 'var(--gloss-ink-secondary)',
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <FieldLabel label="本机服务地址">
                  <input
                    type="url"
                    value={settings.ollama.baseUrl}
                    onChange={(e) =>
                      void handlePatchSetting({
                        ollama: { ...settings.ollama, baseUrl: e.target.value },
                      })
                    }
                    className="gloss-mono w-full rounded-lg px-2.5 py-1.5 text-[12px] outline-none"
                    style={{
                      background: 'var(--gloss-bg)',
                      border: '1px solid var(--gloss-border)',
                      color: 'var(--gloss-ink)',
                    }}
                  />
                </FieldLabel>

                <FieldLabel label="本机模型名称">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={settings.ollama.model}
                      onChange={(e) =>
                        void handlePatchSetting({
                          ollama: { ...settings.ollama, model: e.target.value },
                        })
                      }
                      placeholder="qwen2.5:7b / qwen3:8b / gemma3:4b"
                      className="gloss-mono flex-1 rounded-lg px-2.5 py-1.5 text-[12px] outline-none"
                      style={{
                        background: 'var(--gloss-bg)',
                        border: '1px solid var(--gloss-border)',
                        color: 'var(--gloss-ink)',
                      }}
                    />
                    <button
                      type="button"
                      disabled={fetchingModels}
                      onClick={() => void handleFetchModels('ollama')}
                      className="shrink-0 cursor-pointer rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium disabled:opacity-50"
                      style={{
                        background: 'var(--gloss-bg)',
                        border: '1px solid var(--gloss-border)',
                        color: 'var(--gloss-ink-secondary)',
                      }}
                    >
                      {fetchingModels ? '扫描中…' : '发现本机模型'}
                    </button>
                  </div>
                </FieldLabel>

                {discoveredLocalModels.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {discoveredLocalModels.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          void handlePatchSetting({
                            ollama: { ...settings.ollama, model: m },
                          })
                        }
                        className="gloss-mono cursor-pointer rounded px-2 py-0.5 text-[11px]"
                        style={{
                          background:
                            settings.ollama.model === m
                              ? 'var(--gloss-accent-soft)'
                              : 'var(--gloss-bg)',
                          border: '1px solid var(--gloss-border)',
                          color:
                            settings.ollama.model === m
                              ? 'var(--gloss-accent-ink)'
                              : 'var(--gloss-ink-secondary)',
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}

                <div
                  className="text-[11px] leading-relaxed"
                  style={{ color: 'var(--gloss-ink-muted)' }}
                >
                  如 Ollama 返回 403，请在终端运行{' '}
                  <code className="gloss-mono">launchctl setenv OLLAMA_ORIGINS "*"</code> 并重启 Ollama。
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={testingProvider}
                    onClick={() => void handleTestProvider('ollama')}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 px-3 py-1.5 text-[12px] font-medium disabled:opacity-50"
                    style={{ background: 'var(--gloss-accent)', color: '#ffffff' }}
                  >
                    <RefreshCw size={12} className={testingProvider ? 'animate-spin' : ''} />
                    <span>{testingProvider ? '测试中…' : '测试连接'}</span>
                  </button>
                </div>

                {providerTestResult && <ProviderTestBanner result={providerTestResult} />}
              </div>
            )}

            {/* Config Panel 3: Chrome Built-in AI Diagnostics */}
            {settings.activeProvider === 'chrome-nano' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Activity size={14} style={{ color: 'var(--gloss-accent)' }} />
                    <span className="text-[12.5px] font-medium">Chrome 内置本地 AI 能力矩阵</span>
                  </div>
                  <button
                    type="button"
                    disabled={testingBench}
                    onClick={() => void loadDiagnostics(true)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-medium disabled:opacity-50"
                    style={{
                      background: 'var(--gloss-accent-soft)',
                      border: '1px solid transparent',
                      color: 'var(--gloss-accent-ink)',
                    }}
                  >
                    <RefreshCw size={11.5} className={testingBench ? 'animate-spin' : ''} />
                    <span>{testingBench ? '测速中…' : '实测本地推理'}</span>
                  </button>
                </div>

                {diagnostics?.benchmarkMs !== undefined && (
                  <div
                    className="rounded-lg px-3 py-2 text-[12.5px]"
                    style={{
                      background: 'var(--gloss-accent-soft)',
                      color: 'var(--gloss-ink)',
                    }}
                  >
                    <span className="font-medium">Gemini Nano 耗时：</span>
                    <span className="gloss-mono font-semibold">{diagnostics.benchmarkMs} ms</span>
                    {diagnostics.benchmarkSample && (
                      <span style={{ color: 'var(--gloss-ink-secondary)' }}>
                        {' '}
                        · 「{diagnostics.benchmarkSample}」
                      </span>
                    )}
                  </div>
                )}

                <div
                  className="divide-y rounded-xl"
                  style={{
                    border: '1px solid var(--gloss-border)',
                    borderColor: 'var(--gloss-border)',
                  }}
                >
                  {(diagnostics?.apis ?? []).map((api) => (
                    <div
                      key={api.id}
                      className="flex items-center justify-between px-3 py-2"
                      style={{ borderColor: 'var(--gloss-border)' }}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="text-[12px] font-medium">{api.label}</div>
                        <div className="text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
                          {api.role}
                        </div>
                        {(api.rawStatus || api.errorDetail) && (
                          <div
                            className="gloss-mono mt-0.5 truncate text-[10.5px]"
                            style={{ color: 'var(--gloss-ink-muted)' }}
                          >
                            {api.errorDetail ? `error: ${api.errorDetail}` : `raw: ${api.rawStatus}`}
                          </div>
                        )}
                      </div>
                      <StatusPill status={api.status} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Preferences */}
          <section
            className="space-y-3.5 pt-4"
            style={{ borderTop: '1px solid var(--gloss-border)' }}
          >
            <h3 className="m-0 text-[13px] font-semibold">通用偏好</h3>

            <div className="flex items-center justify-between">
              <div>
                <div className="text-[13px] font-medium">外观主题</div>
                <div className="text-[11.5px]" style={{ color: 'var(--gloss-ink-muted)' }}>
                  跟随系统或固定浅色 / 深色
                </div>
              </div>
              <div
                className="flex rounded-lg p-0.5"
                style={{ background: 'var(--gloss-bg-subtle)' }}
              >
                {(
                  [
                    { id: 'system', label: '跟随系统' },
                    { id: 'light', label: '浅色' },
                    { id: 'dark', label: '深色' },
                  ] as Array<{ id: ThemePreference; label: string }>
                ).map((opt) => {
                  const active = settings.theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handlePatchSetting({ theme: opt.id })}
                      className="cursor-pointer rounded-md border-0 px-2 py-1 text-[11.5px] font-medium"
                      style={{
                        background: active ? 'var(--gloss-bg)' : 'transparent',
                        color: active ? 'var(--gloss-ink)' : 'var(--gloss-ink-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <SettingToggle
              title="本地引擎不可用时自动回退 BYOK"
              description="当 Ollama 未启动或 Chrome Nano 不可用时，若已填 API Key 则无缝回退"
              checked={settings.autoFallbackToByok}
              onChange={(checked) => void handlePatchSetting({ autoFallbackToByok: checked })}
            />

            <SettingToggle
              title="网页语境感知查词"
              description="右键查词时静默提取上下文原句，精准消解一词多义"
              checked={settings.contextAwareLookup}
              onChange={(checked) => void handlePatchSetting({ contextAwareLookup: checked })}
            />

            <SettingToggle
              title="Option / Alt + 双击极速查词"
              description="开启后按住 Alt 双击网页单词即可弹出词典卡"
              checked={settings.altDoubleClickLookup}
              onChange={(checked) => void handlePatchSetting({ altDoubleClickLookup: checked })}
            />

            <div className="flex items-center justify-between pt-1">
              <div>
                <div className="text-[13px] font-medium">本地结果缓存</div>
                <div className="text-[11.5px]" style={{ color: 'var(--gloss-ink-muted)' }}>
                  当前已缓存 {diagnostics?.cacheEntries ?? 0} 条 · 重复查词 5ms 瞬时命中
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleClearCache()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium"
                style={{
                  background: 'var(--gloss-bg-subtle)',
                  border: '1px solid var(--gloss-border)',
                  color: 'var(--gloss-ink)',
                }}
              >
                {cacheCleared ? <Check size={13} /> : <Trash2 size={13} />}
                <span>{cacheCleared ? '已清空' : '清空缓存'}</span>
              </button>
            </div>
          </section>
        </main>
      )}
    </div>
  );
};

const FieldLabel: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <label className="block space-y-1">
    <span className="block text-[11.5px] font-medium" style={{ color: 'var(--gloss-ink-secondary)' }}>
      {label}
    </span>
    {children}
  </label>
);

const ProviderTestBanner: React.FC<{ result: ProviderTestResult }> = ({ result }) => (
  <div
    className="rounded-lg px-3 py-2 text-[12px]"
    style={{
      background: 'var(--gloss-bg)',
      border: `1px solid ${result.ok ? 'var(--gloss-ready)' : 'var(--gloss-danger)'}`,
    }}
  >
    {result.ok ? (
      <div style={{ color: 'var(--gloss-ink)' }}>
        <span className="font-medium" style={{ color: 'var(--gloss-ready)' }}>
          ✓ 连接成功
        </span>
        <span className="gloss-mono"> · {result.elapsedMs}ms</span>
        {result.sample && (
          <span style={{ color: 'var(--gloss-ink-secondary)' }}> · 「{result.sample}」</span>
        )}
      </div>
    ) : (
      <div className="space-y-0.5">
        <div className="font-medium" style={{ color: 'var(--gloss-danger)' }}>
          {result.error}
        </div>
        {result.hint && (
          <div className="text-[11.5px]" style={{ color: 'var(--gloss-ink-secondary)' }}>
            {result.hint}
          </div>
        )}
      </div>
    )}
  </div>
);

const StatusPill: React.FC<{ status: NormalizedAPIStatus }> = ({ status }) => {
  const config: Record<NormalizedAPIStatus, { label: string; color: string }> = {
    available: { label: '已就绪', color: 'var(--gloss-ready)' },
    downloadable: { label: '可下载', color: 'var(--gloss-warn)' },
    downloading: { label: '下载中', color: 'var(--gloss-warn)' },
    unavailable: { label: '未开启', color: 'var(--gloss-ink-muted)' },
    unsupported: { label: '未暴露', color: 'var(--gloss-ink-muted)' },
  };
  const { label, color } = config[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium" style={{ color }}>
      <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
};

const SettingToggle: React.FC<{
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ title, description, checked, onChange }) => (
  <div className="flex items-center justify-between gap-3">
    <div>
      <div className="text-[13px] font-medium">{title}</div>
      <div className="text-[11.5px]" style={{ color: 'var(--gloss-ink-muted)' }}>
        {description}
      </div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full border-0 transition-colors"
      style={{
        background: checked ? 'var(--gloss-accent)' : 'var(--gloss-border-strong)',
      }}
    >
      <span
        className="block h-3.5 w-3.5 rounded-full bg-white transition-transform"
        style={{
          transform: checked ? 'translateX(17px)' : 'translateX(3px)',
        }}
      />
    </button>
  </div>
);

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  CornerDownLeft,
  Download,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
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
import type {
  CapabilityId,
  DiagnosticsReport,
  SummaryStyle,
  ToneStyle,
  UserSettings,
  VocabItem,
} from '../core/types';
import { EngineSettingsPanel } from '../ui/EngineSettingsPanel';
import { ResultSurface } from '../ui/ResultSurface';
import { useGlossExecution } from '../ui/useGlossExecution';

type PanelTab = 'workbench' | 'vocab' | 'settings';
type WorkbenchMode = 'translate' | 'summarize' | 'outline';

function getInitialTab(): PanelTab {
  if (typeof window !== 'undefined') {
    const hash = window.location.hash.replace(/^#/, '');
    if (hash === 'settings' || hash === 'vocab' || hash === 'workbench') {
      return hash;
    }
  }
  return 'workbench';
}

export const SidePanelApp: React.FC = () => {
  const [tab, setTab] = useState<PanelTab>(getInitialTab);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [mode, setMode] = useState<WorkbenchMode>('translate');
  const [input, setInput] = useState('');
  const [submittedText, setSubmittedText] = useState('');
  const [tone, setTone] = useState<ToneStyle>('natural');
  const [summaryStyle, setSummaryStyle] = useState<SummaryStyle>('key-points');
  const [vocab, setVocab] = useState<VocabItem[]>([]);
  const [vocabQuery, setVocabQuery] = useState('');
  const [diagnostics, setDiagnostics] = useState<DiagnosticsReport | null>(null);
  const [testingBench, setTestingBench] = useState(false);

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

  return (
    <div
      className={`gloss-root mx-auto flex min-h-screen max-w-[680px] flex-col ${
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
        <main className="flex-1 p-4">
          <EngineSettingsPanel
            settings={settings}
            diagnostics={diagnostics}
            testingBench={testingBench}
            onPatchSetting={handlePatchSetting}
            onRunNanoDiagnostics={loadDiagnostics}
            onClearCache={async () => {
              await clearRemoteCache();
              await loadDiagnostics(false);
            }}
          />
        </main>
      )}
    </div>
  );
};

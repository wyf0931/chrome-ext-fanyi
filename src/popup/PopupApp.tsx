import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CornerDownLeft,
  PanelRightOpen,
  X,
} from 'lucide-react';
import { MODE_TAB_CAPABILITIES } from '../core/capabilities/registry';
import { fetchDiagnostics, openGlossSidePanel } from '../core/client';
import { classifyInputKind, detectDirection } from '../core/router';
import {
  getSettings,
  listVocab,
  removeVocabItem,
  saveVocabItem,
} from '../core/storage';
import type {
  CapabilityId,
  NormalizedAPIStatus,
  SummaryStyle,
  ToneStyle,
  TranslationDirection,
  UserSettings,
  VocabItem,
} from '../core/types';
import { ResultSurface } from '../ui/ResultSurface';
import { useGlossExecution } from '../ui/useGlossExecution';

type TabMode = 'translate' | 'summarize' | 'outline';

export const PopupApp: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [mode, setMode] = useState<TabMode>('translate');
  const [direction, setDirection] = useState<TranslationDirection>('auto');
  const [tone, setTone] = useState<ToneStyle>('natural');
  const [summaryStyle, setSummaryStyle] = useState<SummaryStyle>('key-points');
  const [input, setInput] = useState('');
  const [submittedText, setSubmittedText] = useState('');
  const [nanoStatus, setNanoStatus] = useState<NormalizedAPIStatus>('available');
  const [vocab, setVocab] = useState<VocabItem[]>([]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const { state, execute, reset } = useGlossExecution();

  useEffect(() => {
    void getSettings().then((s) => {
      setSettings(s);
      setTone(s.defaultTone);
      setSummaryStyle(s.defaultSummaryStyle);
      document.documentElement.setAttribute('data-theme', s.theme);
    });
    void listVocab().then(setVocab);
    void fetchDiagnostics(false)
      .then((report) => {
        const lm = report.apis.find((a) => a.id === 'LanguageModel');
        if (lm) setNanoStatus(lm.status);
      })
      .catch(() => {});

    // Instant autofocus for zero-friction Raycast-like feel
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  const inputKind = useMemo(() => classifyInputKind(input), [input]);
  const inferredDirection = useMemo(
    () => detectDirection(input || submittedText || 'a', direction),
    [input, submittedText, direction],
  );

  const runAction = useCallback(
    (overrides?: {
      text?: string;
      capability?: CapabilityId | 'auto';
      direction?: TranslationDirection;
      tone?: ToneStyle;
      summaryStyle?: SummaryStyle;
      bypassCache?: boolean;
    }) => {
      const targetText = (overrides?.text ?? input).trim();
      if (!targetText) return;

      const requestedCap: CapabilityId | 'auto' =
        overrides?.capability ?? (mode === 'translate' ? 'auto' : mode);

      setSubmittedText(targetText);
      execute({
        text: targetText,
        capability: requestedCap,
        direction: overrides?.direction ?? direction,
        tone: overrides?.tone ?? tone,
        summaryStyle: overrides?.summaryStyle ?? summaryStyle,
        bypassCache: overrides?.bypassCache,
      });
    },
    [input, mode, direction, tone, summaryStyle, execute],
  );

  const cycleDirection = () => {
    const next: TranslationDirection =
      direction === 'auto'
        ? inferredDirection === 'en-to-zh'
          ? 'zh-to-en'
          : 'en-to-zh'
        : direction === 'en-to-zh'
          ? 'zh-to-en'
          : 'auto';
    setDirection(next);
    if (submittedText) {
      runAction({ text: submittedText, direction: next });
    }
  };

  const handleModeSwitch = (nextMode: TabMode) => {
    setMode(nextMode);
    if (input.trim()) {
      runAction({
        text: input,
        capability: nextMode === 'translate' ? 'auto' : nextMode,
      });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      runAction();
    }
  };

  const currentSavedItem = useMemo(() => {
    if (!submittedText || !state.resolvedCapability) return undefined;
    const normalized = submittedText.trim().toLowerCase();
    return vocab.find(
      (v) =>
        v.word.trim().toLowerCase() === normalized &&
        v.capability === state.resolvedCapability,
    );
  }, [vocab, submittedText, state.resolvedCapability]);

  const handleToggleSave = async () => {
    if (!submittedText || !state.resolvedCapability) return;
    if (currentSavedItem) {
      const next = await removeVocabItem(currentSavedItem.id);
      setVocab(next);
      return;
    }

    const summary =
      state.resolvedCapability === 'dictionary' && state.dictionary?.definitions?.length
        ? state.dictionary.definitions
            .map((d) => `${d.pos} ${d.meanings.join('；')}`)
            .join(' | ')
        : state.text.slice(0, 260);

    const next = await saveVocabItem({
      word: state.dictionary?.word || submittedText,
      phonetic: state.dictionary?.phonetic,
      summary,
      capability: state.resolvedCapability,
      dictionary:
        state.resolvedCapability === 'dictionary' && state.dictionary?.definitions
          ? (state.dictionary as VocabItem['dictionary'])
          : undefined,
      translation: state.text,
    });
    setVocab(next);
  };

  const directionLabel =
    direction === 'auto'
      ? inferredDirection === 'en-to-zh'
        ? '自动 · 英 → 中'
        : '自动 · 中 → 英'
      : direction === 'en-to-zh'
        ? '英 → 中'
        : '中 → 英';

  const statusDotColor =
    nanoStatus === 'available'
      ? 'var(--gloss-ready)'
      : nanoStatus === 'downloadable' || nanoStatus === 'downloading'
        ? 'var(--gloss-warn)'
        : 'var(--gloss-danger)';

  return (
    <div
      className={`gloss-root flex max-h-[560px] w-[424px] flex-col ${
        settings?.theme ? `gloss-theme-${settings.theme}` : 'gloss-theme-system'
      }`}
    >
      {/* Header Bar */}
      <header
        className="flex items-center justify-between px-3.5 py-2.5"
        style={{ borderBottom: '1px solid var(--gloss-border)' }}
      >
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full"
            title={`Gemini Nano 状态: ${nanoStatus}`}
            style={{ background: statusDotColor }}
          />
          <span className="text-[13.5px] font-semibold tracking-tight" style={{ color: 'var(--gloss-ink)' }}>
            Gloss
          </span>
        </div>

        {/* Minimal Segmented Control for Extensible Chrome Built-in AI Capabilities */}
        <nav
          className="flex items-center rounded-lg p-0.5"
          style={{ background: 'var(--gloss-bg-subtle)' }}
        >
          {MODE_TAB_CAPABILITIES.map((cap) => {
            const active = mode === cap.id;
            return (
              <button
                key={cap.id}
                type="button"
                onClick={() => handleModeSwitch(cap.id as TabMode)}
                className="cursor-pointer rounded-md border-0 px-2.5 py-1 text-[11.5px] font-medium transition-all"
                style={{
                  background: active ? 'var(--gloss-bg)' : 'transparent',
                  color: active ? 'var(--gloss-ink)' : 'var(--gloss-ink-secondary)',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                {cap.id === 'translate' ? '译 · 词' : cap.shortLabel}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => void openGlossSidePanel().then(() => window.close())}
          title="打开侧边栏工作台、生词本与本地 AI 诊断"
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent transition-colors"
          style={{ color: 'var(--gloss-ink-secondary)' }}
        >
          <PanelRightOpen size={15} strokeWidth={1.7} />
        </button>
      </header>

      {/* Input Well */}
      <section className="px-3.5 pt-3 pb-2.5">
        <div
          className="rounded-xl transition-colors"
          style={{
            background: 'var(--gloss-bg-subtle)',
            border: '1px solid var(--gloss-border)',
          }}
        >
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={mode === 'translate' ? 3 : 4}
            placeholder={
              mode === 'translate'
                ? '输入单词、句子或段落，中英自动互译…'
                : mode === 'summarize'
                  ? '粘贴需要提炼要点的英文或中文段落…'
                  : '粘贴文章或长段落，提取结构化大纲…'
            }
            className="gloss-scroll block w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1.5 text-[14px] leading-[1.6] outline-none"
            style={{ color: 'var(--gloss-ink)' }}
          />

          <div className="flex items-center justify-between px-2.5 pb-2 pt-0.5">
            <div className="flex items-center gap-1.5">
              {mode === 'translate' ? (
                <>
                  <button
                    type="button"
                    onClick={cycleDirection}
                    title="点击切换翻译方向（自动 / 英→中 / 中→英）"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 px-2 py-0.5 text-[11.5px] font-medium transition-colors"
                    style={{
                      background: 'var(--gloss-bg)',
                      color: 'var(--gloss-ink-secondary)',
                      boxShadow: 'inset 0 0 0 1px var(--gloss-border)',
                    }}
                  >
                    <ArrowLeftRight size={11} strokeWidth={1.8} />
                    <span>{directionLabel}</span>
                  </button>
                  {input.trim().length > 0 && (
                    <span
                      className="text-[11px]"
                      style={{ color: 'var(--gloss-ink-muted)' }}
                    >
                      {inputKind === 'word' ? '词典模式' : '译文模式'}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
                  {mode === 'summarize' ? '本地 Summarizer / Nano' : '本地 Gemini Nano 结构提取'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              {input.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setInput('');
                    setSubmittedText('');
                    reset();
                    textareaRef.current?.focus();
                  }}
                  title="清空"
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent"
                  style={{ color: 'var(--gloss-ink-muted)' }}
                >
                  <X size={13} strokeWidth={1.8} />
                </button>
              )}
              <button
                type="button"
                disabled={!input.trim()}
                onClick={() => runAction()}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border-0 px-2.5 text-[11.5px] font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
                style={{
                  background: 'var(--gloss-accent)',
                  color: '#ffffff',
                }}
              >
                <span>{mode === 'translate' ? (inputKind === 'word' && input.trim() ? '查词' : '翻译') : mode === 'summarize' ? '提炼' : '提取'}</span>
                <CornerDownLeft size={11} strokeWidth={2} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Output Surface or Quiet Empty State */}
      <main className="gloss-scroll flex-1 overflow-y-auto px-3.5 pb-3.5">
        {state.status !== 'idle' ? (
          <div className="pt-1">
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
              onLookupWord={(nextWord) => {
                setInput(nextWord);
                setMode('translate');
                runAction({ text: nextWord, capability: 'dictionary' });
              }}
              onSwitchToPassage={() => {
                runAction({ text: submittedText, capability: 'translate' });
              }}
            />
          </div>
        ) : (
          <div className="space-y-2.5 pt-0.5">
            {vocab.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
                  最近收藏
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {vocab.slice(0, 5).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setInput(item.word);
                        setMode('translate');
                        runAction({ text: item.word, capability: item.capability });
                      }}
                      className="cursor-pointer rounded-md px-2 py-1 text-[12px] transition-colors"
                      style={{
                        background: 'var(--gloss-bg-subtle)',
                        border: '1px solid var(--gloss-border)',
                        color: 'var(--gloss-ink-secondary)',
                      }}
                    >
                      {item.word}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div
              className="flex items-center justify-between pt-1.5 text-[11px]"
              style={{
                borderTop: '1px solid var(--gloss-border)',
                color: 'var(--gloss-ink-muted)',
              }}
            >
              <span>100% 本地模型 · 拒绝机翻</span>
              <span className="gloss-mono">Enter 执行 · ⇧Enter 换行</span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

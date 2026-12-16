import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GripHorizontal, Pin, X } from 'lucide-react';
import { MODE_TAB_CAPABILITIES } from '../core/capabilities/registry';
import {
  getSettings,
  listVocab,
  removeVocabItem,
  saveVocabItem,
} from '../core/storage';
import type {
  CapabilityId,
  SummaryStyle,
  ToneStyle,
  UserSettings,
  VocabItem,
} from '../core/types';
import { ResultSurface } from '../ui/ResultSurface';
import { useGlossExecution } from '../ui/useGlossExecution';

export interface PopoverTriggerPayload {
  text: string;
  capability: CapabilityId | 'auto';
  contextSentence?: string;
  pageTitle?: string;
  pageUrl?: string;
  anchorRect: {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
}

interface PopoverAppProps {
  payload: PopoverTriggerPayload;
  onClose: () => void;
}

const POPOVER_WIDTH = 396;
const MARGIN = 12;

function computeInitialPosition(rect: PopoverTriggerPayload['anchorRect']) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let left = rect.left;
  if (left + POPOVER_WIDTH > vw - MARGIN) {
    left = vw - POPOVER_WIDTH - MARGIN;
  }
  left = Math.max(MARGIN, left);

  // Place below selection by default; flip above if near bottom edge
  const spaceBelow = vh - rect.bottom;
  const estimatedHeight = 290;
  let top = rect.bottom + 8;
  if (spaceBelow < estimatedHeight && rect.top > estimatedHeight) {
    top = Math.max(MARGIN, rect.top - estimatedHeight - 8);
  } else {
    top = Math.min(vh - 160, Math.max(MARGIN, top));
  }

  return { x: Math.round(left), y: Math.round(top) };
}

export const PopoverApp: React.FC<PopoverAppProps> = ({ payload, onClose }) => {
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState(() => computeInitialPosition(payload.anchorRect));
  const [activeText, setActiveText] = useState(payload.text);
  const [activeContext, setActiveContext] = useState(payload.contextSentence);
  const [tone, setTone] = useState<ToneStyle>('natural');
  const [summaryStyle, setSummaryStyle] = useState<SummaryStyle>('key-points');
  const [vocab, setVocab] = useState<VocabItem[]>([]);

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { state, execute } = useGlossExecution();

  // Sync position & trigger execution whenever payload changes
  useEffect(() => {
    setActiveText(payload.text);
    setActiveContext(payload.contextSentence);
    if (!pinned) {
      setPosition(computeInitialPosition(payload.anchorRect));
    }

    void getSettings().then((s) => {
      setSettings(s);
      setTone(s.defaultTone);
      setSummaryStyle(s.defaultSummaryStyle);

      execute({
        text: payload.text,
        capability: payload.capability,
        contextSentence: s.contextAwareLookup ? payload.contextSentence : undefined,
        pageTitle: payload.pageTitle,
        tone: s.defaultTone,
        summaryStyle: s.defaultSummaryStyle,
      });
    });

    void listVocab().then(setVocab);
  }, [payload, execute, pinned]);

  // Esc key & outside click dismissal (respects pinned state)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      if (pinned) return;
      const path = e.composedPath();
      if (containerRef.current && !path.includes(containerRef.current)) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('mousedown', handlePointerDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('mousedown', handlePointerDown, true);
    };
  }, [pinned, onClose]);

  // Smooth header drag
  const handleDragStart = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: position.x,
      origY: position.y,
    };

    const handleMove = (moveEvent: MouseEvent) => {
      if (!dragRef.current) return;
      const dx = moveEvent.clientX - dragRef.current.startX;
      const dy = moveEvent.clientY - dragRef.current.startY;
      setPosition({
        x: Math.max(8, Math.min(window.innerWidth - POPOVER_WIDTH - 8, dragRef.current.origX + dx)),
        y: Math.max(8, Math.min(window.innerHeight - 80, dragRef.current.origY + dy)),
      });
    };

    const handleUp = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  const runWith = useCallback(
    (overrides: {
      text?: string;
      capability?: CapabilityId | 'auto';
      contextSentence?: string;
      tone?: ToneStyle;
      summaryStyle?: SummaryStyle;
      bypassCache?: boolean;
    }) => {
      const nextText = overrides.text ?? activeText;
      const nextCtx = overrides.contextSentence !== undefined ? overrides.contextSentence : activeContext;
      execute({
        text: nextText,
        capability: overrides.capability ?? state.resolvedCapability ?? payload.capability,
        contextSentence: settings?.contextAwareLookup === false ? undefined : nextCtx,
        pageTitle: payload.pageTitle,
        tone: overrides.tone ?? tone,
        summaryStyle: overrides.summaryStyle ?? summaryStyle,
        bypassCache: overrides.bypassCache,
      });
    },
    [
      activeText,
      activeContext,
      execute,
      state.resolvedCapability,
      payload.capability,
      payload.pageTitle,
      settings?.contextAwareLookup,
      tone,
      summaryStyle,
    ],
  );

  const currentSavedItem = useMemo(() => {
    if (!activeText || !state.resolvedCapability) return undefined;
    const norm = activeText.trim().toLowerCase();
    return vocab.find(
      (v) =>
        v.word.trim().toLowerCase() === norm && v.capability === state.resolvedCapability,
    );
  }, [vocab, activeText, state.resolvedCapability]);

  const handleToggleSave = async () => {
    if (!activeText || !state.resolvedCapability) return;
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
        word: state.dictionary?.word || activeText,
        phonetic: state.dictionary?.phonetic,
        summary,
        capability: state.resolvedCapability,
        contextSentence: activeContext,
        pageTitle: payload.pageTitle,
        pageUrl: payload.pageUrl,
        dictionary:
          state.resolvedCapability === 'dictionary' && state.dictionary?.definitions
            ? (state.dictionary as VocabItem['dictionary'])
            : undefined,
        translation: state.text,
      }),
    );
  };

  const activeModeTab: CapabilityId =
    state.resolvedCapability === 'summarize' || state.resolvedCapability === 'outline'
      ? state.resolvedCapability
      : 'translate';

  return (
    <div
      ref={containerRef}
      className={`gloss-root gloss-popover-enter fixed flex max-h-[76vh] flex-col overflow-hidden rounded-2xl ${
        settings?.theme ? `gloss-theme-${settings.theme}` : 'gloss-theme-system'
      }`}
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${POPOVER_WIDTH}px`,
        zIndex: 2147483647,
        boxShadow: 'var(--gloss-shadow)',
        border: '1px solid var(--gloss-border)',
      }}
    >
      {/* Draggable Title & Capability Switcher */}
      <div
        onMouseDown={handleDragStart}
        className="flex cursor-grab items-center justify-between px-3 py-2 select-none active:cursor-grabbing"
        style={{
          borderBottom: '1px solid var(--gloss-border)',
          background: 'var(--gloss-bg)',
        }}
      >
        <div className="flex items-center gap-1.5">
          <GripHorizontal size={13} style={{ color: 'var(--gloss-ink-muted)' }} />
          <div
            className="flex items-center rounded-md p-0.5"
            style={{ background: 'var(--gloss-bg-subtle)' }}
          >
            {MODE_TAB_CAPABILITIES.map((cap) => {
              const active = activeModeTab === cap.id;
              return (
                <button
                  key={cap.id}
                  type="button"
                  onClick={() =>
                    runWith({
                      capability: cap.id === 'translate' ? 'auto' : cap.id,
                    })
                  }
                  className="cursor-pointer rounded border-0 px-2 py-0.5 text-[11px] font-medium transition-colors"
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
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setPinned((p) => !p)}
            title={pinned ? '取消固定' : '固定浮窗（点击页面外部不关闭）'}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 transition-colors"
            style={{
              background: pinned ? 'var(--gloss-accent-soft)' : 'transparent',
              color: pinned ? 'var(--gloss-accent)' : 'var(--gloss-ink-muted)',
            }}
          >
            <Pin size={13} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="关闭 (Esc)"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent transition-colors"
            style={{ color: 'var(--gloss-ink-muted)' }}
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      {/* Compact Source Snippet Preview (only for passage/summarize/outline; dictionary displays headword directly) */}
      {state.resolvedCapability !== 'dictionary' && (
        <div
          className="px-3.5 py-2 text-[12px] leading-snug"
          style={{
            background: 'var(--gloss-bg-subtle)',
            borderBottom: '1px solid var(--gloss-border)',
            color: 'var(--gloss-ink-secondary)',
          }}
        >
          <div className="line-clamp-2">{activeText}</div>
        </div>
      )}

      {/* Main Dual-Morphing Result Body */}
      <div className="gloss-scroll overflow-y-auto px-3.5 py-3">
        <ResultSurface
          sourceText={activeText}
          state={state}
          tone={tone}
          summaryStyle={summaryStyle}
          isSaved={Boolean(currentSavedItem)}
          onChangeTone={(nextTone) => {
            setTone(nextTone);
            runWith({ capability: 'translate', tone: nextTone });
          }}
          onChangeSummaryStyle={(nextStyle) => {
            setSummaryStyle(nextStyle);
            runWith({ capability: 'summarize', summaryStyle: nextStyle });
          }}
          onRegenerate={() => runWith({ bypassCache: true })}
          onRetry={() => runWith({ bypassCache: true })}
          onToggleSave={() => void handleToggleSave()}
          onLookupWord={(nextWord) => {
            setActiveText(nextWord);
            setActiveContext(undefined);
            runWith({ text: nextWord, capability: 'dictionary', contextSentence: undefined });
          }}
          onSwitchToPassage={() => runWith({ capability: 'translate' })}
        />
      </div>
    </div>
  );
};

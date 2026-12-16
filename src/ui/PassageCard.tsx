import React, { useState } from 'react';
import { Bookmark, Check, Copy, RotateCcw, Volume2 } from 'lucide-react';
import { speakOffline } from '../core/client';
import type {
  CapabilityId,
  StreamEngineTag,
  SummaryStyle,
  ToneStyle,
} from '../core/types';
import { MarkdownBlocks } from './MarkdownBlocks';

interface PassageCardProps {
  capability: CapabilityId;
  text: string;
  streaming: boolean;
  tone: ToneStyle;
  summaryStyle: SummaryStyle;
  engine: StreamEngineTag | null;
  engineLabel?: string | null;
  elapsedMs: number | null;
  fromCache: boolean;
  isSaved: boolean;
  onChangeTone: (tone: ToneStyle) => void;
  onChangeSummaryStyle: (style: SummaryStyle) => void;
  onRegenerate: () => void;
  onToggleSave: () => void;
}

const TONE_OPTIONS: Array<{ id: ToneStyle; label: string }> = [
  { id: 'natural', label: '自然地道' },
  { id: 'technical', label: '专业精准' },
  { id: 'concise', label: '简洁克制' },
];

const SUMMARY_OPTIONS: Array<{ id: SummaryStyle; label: string }> = [
  { id: 'key-points', label: '核心要点' },
  { id: 'tldr', label: '一句话总结' },
  { id: 'headline', label: '精炼标题' },
];

export const PassageCard: React.FC<PassageCardProps> = ({
  capability,
  text,
  streaming,
  tone,
  summaryStyle,
  engine,
  engineLabel,
  elapsedMs,
  fromCache,
  isSaved,
  onChangeTone,
  onChangeSummaryStyle,
  onRegenerate,
  onToggleSave,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const resolvedEngineLabel =
    engineLabel ||
    (engine === 'chrome-summarizer'
      ? 'Chrome Summarizer'
      : fromCache
        ? '本地缓存'
        : 'Gloss AI');

  return (
    <div className="space-y-3">
      {/* Main Rendered Result */}
      <div className="min-h-[44px]">
        {!text && streaming ? (
          <div className="space-y-2.5 py-1">
            <div className="gloss-skeleton-line w-11/12" />
            <div className="gloss-skeleton-line w-4/5" />
            <div className="gloss-skeleton-line w-3/5" />
          </div>
        ) : capability === 'summarize' || capability === 'outline' ? (
          <MarkdownBlocks text={text} streaming={streaming} />
        ) : (
          <div
            className="whitespace-pre-wrap text-[14.5px] leading-[1.72]"
            style={{ color: 'var(--gloss-ink)' }}
          >
            {text}
            {streaming && <span className="gloss-caret" />}
          </div>
        )}
      </div>

      {/* Bottom Utility Strip: Style Pills + Copy / Speak / Save / Regenerate */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 pt-2.5"
        style={{ borderTop: '1px solid var(--gloss-border)' }}
      >
        <div className="flex items-center gap-1">
          {capability === 'translate' &&
            TONE_OPTIONS.map((opt) => {
              const active = tone === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTone(opt.id)}
                  className="cursor-pointer rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors"
                  style={{
                    border: active
                      ? '1px solid var(--gloss-accent)'
                      : '1px solid transparent',
                    background: active ? 'var(--gloss-accent-soft)' : 'transparent',
                    color: active ? 'var(--gloss-accent-ink)' : 'var(--gloss-ink-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}

          {capability === 'summarize' &&
            SUMMARY_OPTIONS.map((opt) => {
              const active = summaryStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeSummaryStyle(opt.id)}
                  className="cursor-pointer rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors"
                  style={{
                    border: active
                      ? '1px solid var(--gloss-accent)'
                      : '1px solid transparent',
                    background: active ? 'var(--gloss-accent-soft)' : 'transparent',
                    color: active ? 'var(--gloss-accent-ink)' : 'var(--gloss-ink-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}

          {capability === 'outline' && (
            <span className="gloss-mono text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
              {streaming
                ? '结构提取中…'
                : `${resolvedEngineLabel}${elapsedMs ? ` · ${(elapsedMs / 1000).toFixed(2)}s` : ''}`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          {text && capability === 'translate' && (
            <button
              type="button"
              onClick={() => speakOffline(text)}
              title="朗读译文"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent transition-colors"
              style={{ color: 'var(--gloss-ink-secondary)' }}
            >
              <Volume2 size={13.5} strokeWidth={1.7} />
            </button>
          )}
          <button
            type="button"
            onClick={onRegenerate}
            title="跳过缓存重新生成"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent transition-colors"
            style={{ color: 'var(--gloss-ink-secondary)' }}
          >
            <RotateCcw size={13} strokeWidth={1.7} />
          </button>
          <button
            type="button"
            onClick={onToggleSave}
            title={isSaved ? '已收藏' : '收藏到生词与笔记'}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 transition-colors"
            style={{
              background: isSaved ? 'var(--gloss-accent-soft)' : 'transparent',
              color: isSaved ? 'var(--gloss-accent)' : 'var(--gloss-ink-secondary)',
            }}
          >
            <Bookmark size={13.5} strokeWidth={1.7} fill={isSaved ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            title="复制结果"
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border-0 px-2 text-[11.5px] font-medium transition-colors"
            style={{
              background: copied ? 'var(--gloss-accent-soft)' : 'var(--gloss-bg-subtle)',
              color: copied ? 'var(--gloss-accent-ink)' : 'var(--gloss-ink)',
            }}
          >
            {copied ? <Check size={12.5} strokeWidth={2.2} /> : <Copy size={12.5} strokeWidth={1.7} />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      </div>

      {/* Subtle Telemetry Line for translate/summarize */}
      {capability !== 'outline' && (
        <div
          className="flex items-center justify-end text-[10.5px]"
          style={{ color: 'var(--gloss-ink-muted)' }}
        >
          <span className="gloss-mono truncate">
            {streaming
              ? `${resolvedEngineLabel} 推理中…`
              : fromCache
                ? `本地缓存 · ${elapsedMs ?? 1}ms`
                : elapsedMs
                  ? `${resolvedEngineLabel} · ${(elapsedMs / 1000).toFixed(2)}s`
                  : resolvedEngineLabel}
          </span>
        </div>
      )}
    </div>
  );
};

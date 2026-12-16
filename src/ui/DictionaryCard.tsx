import React, { useState } from 'react';
import { Bookmark, Check, Copy, Volume2 } from 'lucide-react';
import { speakOffline } from '../core/client';
import type { DictionaryEntry } from '../core/types';

interface DictionaryCardProps {
  word: string;
  entry: Partial<DictionaryEntry> | null;
  rawFallbackText?: string;
  streaming: boolean;
  isSaved: boolean;
  onToggleSave: () => void;
  onLookupWord: (word: string) => void;
  onSwitchToPassage: () => void;
  engineLabel?: string | null;
  elapsedMs?: number | null;
  fromCache?: boolean;
}

export const DictionaryCard: React.FC<DictionaryCardProps> = ({
  word,
  entry,
  rawFallbackText,
  streaming,
  isSaved,
  onToggleSave,
  onLookupWord,
  onSwitchToPassage,
  engineLabel,
  elapsedMs,
  fromCache,
}) => {
  const [copied, setCopied] = useState(false);

  const headword = entry?.word || word;
  const phonetic = entry?.phonetic;
  const contextMeaning = entry?.contextMeaning;
  const definitions = entry?.definitions ?? [];
  const examples = entry?.examples ?? [];
  const synonyms = entry?.synonyms ?? [];

  const handleCopy = async () => {
    const summaryLines = [
      `${headword}${phonetic ? ` ${phonetic}` : ''}`,
      ...(contextMeaning ? [`语境：${contextMeaning}`] : []),
      ...definitions.map((d) => `${d.pos} ${d.meanings.join('；')}`),
    ];
    const copyText = summaryLines.length > 1 ? summaryLines.join('\n') : rawFallbackText || headword;
    await navigator.clipboard.writeText(copyText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="space-y-3.5">
      {/* Headword + IPA + Offline Pronunciation */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2
              className="gloss-headword m-0 text-[22px] font-semibold leading-tight"
              style={{ color: 'var(--gloss-ink)' }}
            >
              {headword}
            </h2>
            {phonetic && (
              <span
                className="gloss-mono text-[12px]"
                style={{ color: 'var(--gloss-ink-secondary)' }}
              >
                {phonetic}
              </span>
            )}
            <button
              type="button"
              onClick={() => speakOffline(headword)}
              title="本地系统朗读发音"
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 transition-colors"
              style={{
                background: 'var(--gloss-bg-subtle)',
                color: 'var(--gloss-ink-secondary)',
              }}
            >
              <Volume2 size={13} strokeWidth={1.8} />
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleCopy}
            title="复制释义"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 transition-colors"
            style={{
              background: 'transparent',
              color: copied ? 'var(--gloss-ready)' : 'var(--gloss-ink-secondary)',
            }}
          >
            {copied ? <Check size={14} strokeWidth={2} /> : <Copy size={14} strokeWidth={1.7} />}
          </button>
          <button
            type="button"
            onClick={onToggleSave}
            title={isSaved ? '已收藏到生词本' : '加入本地生词本'}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 transition-colors"
            style={{
              background: isSaved ? 'var(--gloss-accent-soft)' : 'transparent',
              color: isSaved ? 'var(--gloss-accent)' : 'var(--gloss-ink-secondary)',
            }}
          >
            <Bookmark size={14} strokeWidth={1.7} fill={isSaved ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>

      {/* Contextual Meaning Highlight (Only shown when disambiguated from webpage sentence) */}
      {contextMeaning && (
        <div
          className="rounded-lg px-3 py-2.5"
          style={{
            background: 'var(--gloss-accent-soft)',
            borderLeft: '2.5px solid var(--gloss-accent)',
          }}
        >
          <div
            className="mb-0.5 text-[11px] font-medium"
            style={{ color: 'var(--gloss-accent-ink)' }}
          >
            当前语境释义
          </div>
          <div className="text-[13.5px] leading-[1.55]" style={{ color: 'var(--gloss-ink)' }}>
            {contextMeaning}
          </div>
        </div>
      )}

      {/* Structured Part-of-Speech Definitions */}
      {definitions.length > 0 ? (
        <div className="space-y-2">
          {definitions.map((def, i) => (
            <div key={i} className="flex items-baseline gap-2.5 text-[14px] leading-[1.6]">
              <span
                className="gloss-mono w-10 shrink-0 text-right text-[11.5px] font-medium"
                style={{ color: 'var(--gloss-accent)' }}
              >
                {def.pos}
              </span>
              <span className="flex-1" style={{ color: 'var(--gloss-ink)' }}>
                {def.meanings.join('；')}
              </span>
            </div>
          ))}
        </div>
      ) : streaming ? (
        <div className="space-y-2 py-1">
          <div className="gloss-skeleton-line w-4/5" />
          <div className="gloss-skeleton-line w-3/5" />
        </div>
      ) : rawFallbackText ? (
        <div
          className="whitespace-pre-wrap text-[14px] leading-[1.65]"
          style={{ color: 'var(--gloss-ink)' }}
        >
          {rawFallbackText}
        </div>
      ) : null}

      {/* Idiomatic Bilingual Examples */}
      {examples.length > 0 && (
        <div
          className="space-y-2 rounded-lg p-3"
          style={{
            background: 'var(--gloss-bg-subtle)',
            border: '1px solid var(--gloss-border)',
          }}
        >
          {examples.map((ex, i) => (
            <div key={i} className="space-y-0.5">
              <div className="text-[13px] leading-[1.55]" style={{ color: 'var(--gloss-ink)' }}>
                {ex.en}
              </div>
              <div
                className="text-[12.5px] leading-[1.55]"
                style={{ color: 'var(--gloss-ink-secondary)' }}
              >
                {ex.zh}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Clickable Synonym Chips for Chained Lookup */}
      {synonyms.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11.5px]" style={{ color: 'var(--gloss-ink-muted)' }}>
            近义
          </span>
          {synonyms.map((syn) => (
            <button
              key={syn}
              type="button"
              onClick={() => onLookupWord(syn)}
              className="cursor-pointer rounded-md px-2 py-0.5 text-[12px] transition-colors"
              style={{
                background: 'var(--gloss-bg-subtle)',
                border: '1px solid var(--gloss-border)',
                color: 'var(--gloss-ink-secondary)',
              }}
            >
              {syn}
            </button>
          ))}
        </div>
      )}

      {/* Quiet Footer Metadata */}
      <div
        className="flex items-center justify-between pt-1 text-[11.5px]"
        style={{
          borderTop: '1px solid var(--gloss-border)',
          color: 'var(--gloss-ink-muted)',
        }}
      >
        <button
          type="button"
          onClick={onSwitchToPassage}
          className="cursor-pointer border-0 bg-transparent p-0 text-[11.5px] transition-colors hover:underline"
          style={{ color: 'var(--gloss-ink-secondary)' }}
        >
          按整句译文查看
        </button>
        <span className="gloss-mono truncate text-[11px]">
          {streaming
            ? `${engineLabel || 'AI'} 推理中…`
            : fromCache
              ? `本地缓存 · ${elapsedMs ?? 1}ms`
              : elapsedMs
                ? `${engineLabel || 'AI'} · ${(elapsedMs / 1000).toFixed(2)}s`
                : engineLabel || 'Gloss AI'}
        </span>
      </div>
    </div>
  );
};

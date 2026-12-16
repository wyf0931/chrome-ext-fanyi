import React from 'react';
import type { GlossExecutionState } from './useGlossExecution';
import type { SummaryStyle, ToneStyle } from '../core/types';
import { DictionaryCard } from './DictionaryCard';
import { PassageCard } from './PassageCard';
import { ErrorBanner } from './ErrorBanner';

interface ResultSurfaceProps {
  sourceText: string;
  state: GlossExecutionState;
  tone: ToneStyle;
  summaryStyle: SummaryStyle;
  isSaved: boolean;
  onChangeTone: (tone: ToneStyle) => void;
  onChangeSummaryStyle: (style: SummaryStyle) => void;
  onRegenerate: () => void;
  onRetry: () => void;
  onToggleSave: () => void;
  onLookupWord: (word: string) => void;
  onSwitchToPassage: () => void;
  onOpenSettings?: () => void;
}

export const ResultSurface: React.FC<ResultSurfaceProps> = ({
  sourceText,
  state,
  tone,
  summaryStyle,
  isSaved,
  onChangeTone,
  onChangeSummaryStyle,
  onRegenerate,
  onRetry,
  onToggleSave,
  onLookupWord,
  onSwitchToPassage,
  onOpenSettings,
}) => {
  if (state.status === 'idle') return null;

  if (state.status === 'error' && state.error) {
    return (
      <ErrorBanner
        code={state.error.code}
        message={state.error.message}
        hint={state.error.hint}
        onRetry={onRetry}
        onOpenSettings={onOpenSettings}
      />
    );
  }

  const isStreaming = state.status === 'loading' || state.status === 'streaming';

  if (state.resolvedCapability === 'dictionary') {
    return (
      <DictionaryCard
        word={sourceText}
        entry={state.dictionary}
        rawFallbackText={state.text}
        streaming={isStreaming}
        isSaved={isSaved}
        onToggleSave={onToggleSave}
        onLookupWord={onLookupWord}
        onSwitchToPassage={onSwitchToPassage}
        engineLabel={state.engineLabel}
        elapsedMs={state.elapsedMs}
        fromCache={state.fromCache}
      />
    );
  }

  return (
    <PassageCard
      capability={state.resolvedCapability ?? 'translate'}
      text={state.text}
      streaming={isStreaming}
      tone={tone}
      summaryStyle={summaryStyle}
      engine={state.engine}
      engineLabel={state.engineLabel}
      elapsedMs={state.elapsedMs}
      fromCache={state.fromCache}
      isSaved={isSaved}
      onChangeTone={onChangeTone}
      onChangeSummaryStyle={onChangeSummaryStyle}
      onRegenerate={onRegenerate}
      onToggleSave={onToggleSave}
    />
  );
};

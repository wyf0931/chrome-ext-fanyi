import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorBannerProps {
  message: string;
  hint?: string;
  onRetry?: () => void;
}

export const ErrorBanner: React.FC<ErrorBannerProps> = ({ message, hint, onRetry }) => {
  return (
    <div
      className="rounded-lg p-3 text-[13px]"
      style={{
        background: 'var(--gloss-bg-subtle)',
        border: '1px solid var(--gloss-border-strong)',
      }}
    >
      <div className="flex items-start gap-2">
        <AlertCircle
          size={15}
          strokeWidth={1.8}
          className="mt-0.5 shrink-0"
          style={{ color: 'var(--gloss-danger)' }}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="font-medium leading-snug" style={{ color: 'var(--gloss-ink)' }}>
            {message}
          </div>
          {hint && (
            <div className="text-[12px] leading-relaxed" style={{ color: 'var(--gloss-ink-secondary)' }}>
              {hint}
            </div>
          )}
          {onRetry && (
            <div className="pt-1">
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[12px] font-medium"
                style={{
                  background: 'var(--gloss-bg)',
                  border: '1px solid var(--gloss-border-strong)',
                  color: 'var(--gloss-ink)',
                }}
              >
                <RotateCcw size={12} strokeWidth={1.8} />
                <span>重试</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

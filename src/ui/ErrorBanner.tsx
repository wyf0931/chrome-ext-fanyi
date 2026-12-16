import React from 'react';
import { AlertCircle, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { openGlossSidePanel } from '../core/client';

interface ErrorBannerProps {
  code?: string;
  message: string;
  hint?: string;
  onRetry?: () => void;
  onOpenSettings?: () => void;
}

export const ErrorBanner: React.FC<ErrorBannerProps> = ({
  code,
  message,
  hint,
  onRetry,
  onOpenSettings,
}) => {
  const showSettingsCta =
    code === 'CONFIG_REQUIRED' || code === 'UNAVAILABLE' || code === 'DOWNLOAD_REQUIRED';

  const handleOpenSettings = () => {
    if (onOpenSettings) {
      onOpenSettings();
      return;
    }
    void openGlossSidePanel('settings');
  };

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
            <div
              className="text-[12px] leading-relaxed"
              style={{ color: 'var(--gloss-ink-secondary)' }}
            >
              {hint}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
            {showSettingsCta && (
              <button
                type="button"
                onClick={handleOpenSettings}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 px-2.5 py-1 text-[12px] font-medium"
                style={{
                  background: 'var(--gloss-accent)',
                  color: '#ffffff',
                }}
              >
                <SlidersHorizontal size={12} strokeWidth={1.8} />
                <span>配置模型引擎</span>
              </button>
            )}
            {onRetry && (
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
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

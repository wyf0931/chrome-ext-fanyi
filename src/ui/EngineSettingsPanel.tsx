import React, { useState } from 'react';
import {
  Activity,
  Check,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  discoverModels,
  testOpenAICompatibleConnection,
} from '../core/ai/openai-client';
import {
  LOCAL_SERVER_PRESETS,
  OPENAI_PRESETS,
  type DiagnosticsReport,
  type NormalizedAPIStatus,
  type ProviderId,
  type ProviderTestResult,
  type ThemePreference,
  type UserSettings,
} from '../core/types';

interface EngineSettingsPanelProps {
  settings: UserSettings;
  diagnostics: DiagnosticsReport | null;
  testingBench: boolean;
  compact?: boolean;
  onPatchSetting: (patch: Partial<UserSettings>) => Promise<void>;
  onRunNanoDiagnostics: (runBenchmark: boolean) => Promise<void>;
  onClearCache: () => Promise<void>;
}

export const EngineSettingsPanel: React.FC<EngineSettingsPanelProps> = ({
  settings,
  diagnostics,
  testingBench,
  compact = false,
  onPatchSetting,
  onRunNanoDiagnostics,
  onClearCache,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [discoveredOpenAIModels, setDiscoveredOpenAIModels] = useState<string[]>([]);
  const [discoveredLocalModels, setDiscoveredLocalModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testingProvider, setTestingProvider] = useState(false);
  const [providerTestResult, setProviderTestResult] = useState<ProviderTestResult | null>(null);
  const [cacheCleared, setCacheCleared] = useState(false);

  const handleSelectOpenAIPreset = (presetId: string) => {
    const preset = OPENAI_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setProviderTestResult(null);
    setDiscoveredOpenAIModels([]);
    void onPatchSetting({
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
    const preset = LOCAL_SERVER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setProviderTestResult(null);
    setDiscoveredLocalModels([]);
    void onPatchSetting({
      ollama: {
        presetId: preset.id,
        baseUrl: preset.baseUrl,
        model: preset.defaultModel,
      },
    });
  };

  const handleFetchModels = async (target: 'openai' | 'ollama') => {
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
          await onPatchSetting({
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

  const handleClear = async () => {
    await onClearCache();
    setCacheCleared(true);
    setTimeout(() => setCacheCleared(false), 1600);
  };

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {/* Active Engine Selector */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="m-0 text-[12.5px] font-semibold">AI 推理引擎</h3>
          <span className="text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
            Key 仅存本机浏览器
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'openai-compatible', title: 'OpenAI 兼容', sub: 'BYOK 直连', icon: Globe },
              { id: 'ollama', title: '本机服务', sub: 'Ollama / LM', icon: HardDrive },
              { id: 'chrome-nano', title: 'Chrome 内置', sub: 'Gemini Nano', icon: Cpu },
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
                  void onPatchSetting({ activeProvider: card.id });
                  if (card.id === 'chrome-nano') {
                    void onRunNanoDiagnostics(false);
                  }
                }}
                className="flex cursor-pointer flex-col items-start gap-0.5 rounded-xl p-2.5 text-left transition-colors"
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

        {/* Panel 1: OpenAI-Compatible BYOK */}
        {settings.activeProvider === 'openai-compatible' && (
          <div
            className="space-y-2.5 rounded-xl p-3"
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
                  void onPatchSetting({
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

            <FieldLabel label="API Key（自动保存，直连目标端点）">
              <div className="relative flex items-center">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={settings.openai.apiKey}
                  onChange={(e) =>
                    void onPatchSetting({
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
                    void onPatchSetting({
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
                      void onPatchSetting({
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
                修改即时自动保存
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

        {/* Panel 2: Local Ollama / LM Studio */}
        {settings.activeProvider === 'ollama' && (
          <div
            className="space-y-2.5 rounded-xl p-3"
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
                  void onPatchSetting({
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
                    void onPatchSetting({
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
                      void onPatchSetting({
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

            <div className="text-[11px] leading-relaxed" style={{ color: 'var(--gloss-ink-muted)' }}>
              若 Ollama 返回 403，终端执行{' '}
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

        {/* Panel 3: Chrome Built-in AI Diagnostics */}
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
                onClick={() => void onRunNanoDiagnostics(true)}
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

      {/* General Preferences */}
      <section
        className="space-y-3 pt-3.5"
        style={{ borderTop: '1px solid var(--gloss-border)' }}
      >
        <h3 className="m-0 text-[12.5px] font-semibold">通用偏好</h3>

        <div className="flex items-center justify-between">
          <div>
            <div className="text-[12.5px] font-medium">外观主题</div>
            <div className="text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
              跟随系统或固定深浅色
            </div>
          </div>
          <div
            className="flex rounded-lg p-0.5"
            style={{ background: 'var(--gloss-bg-subtle)' }}
          >
            {(
              [
                { id: 'system', label: '自动' },
                { id: 'light', label: '浅色' },
                { id: 'dark', label: '深色' },
              ] as Array<{ id: ThemePreference; label: string }>
            ).map((opt) => {
              const active = settings.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void onPatchSetting({ theme: opt.id })}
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
          description="当 Ollama 未启动或 Chrome Nano 不可用时，若已填 Key 自动回退"
          checked={settings.autoFallbackToByok}
          onChange={(checked) => void onPatchSetting({ autoFallbackToByok: checked })}
        />

        <SettingToggle
          title="网页语境感知查词"
          description="右键查词时静默提取上下文原句，精准消解一词多义"
          checked={settings.contextAwareLookup}
          onChange={(checked) => void onPatchSetting({ contextAwareLookup: checked })}
        />

        <SettingToggle
          title="Option / Alt + 双击极速查词"
          description="开启后按住 Alt 双击网页单词即可弹出词典卡"
          checked={settings.altDoubleClickLookup}
          onChange={(checked) => void onPatchSetting({ altDoubleClickLookup: checked })}
        />

        <div className="flex items-center justify-between pt-0.5">
          <div>
            <div className="text-[12.5px] font-medium">本地结果缓存</div>
            <div className="text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
              已缓存 {diagnostics?.cacheEntries ?? 0} 条 · 重复查词 5ms 命中
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClear()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium"
            style={{
              background: 'var(--gloss-bg-subtle)',
              border: '1px solid var(--gloss-border)',
              color: 'var(--gloss-ink)',
            }}
          >
            {cacheCleared ? <Check size={12.5} /> : <Trash2 size={12.5} />}
            <span>{cacheCleared ? '已清空' : '清空缓存'}</span>
          </button>
        </div>
      </section>
    </div>
  );
};

const FieldLabel: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <label className="block space-y-1">
    <span
      className="block text-[11.5px] font-medium"
      style={{ color: 'var(--gloss-ink-secondary)' }}
    >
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
      <div className="text-[12.5px] font-medium">{title}</div>
      <div className="text-[11px]" style={{ color: 'var(--gloss-ink-muted)' }}>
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

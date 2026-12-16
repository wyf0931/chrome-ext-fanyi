import { chromeAIRuntime } from './ai/runtime';
import { executeCapability } from './capabilities/registry';
import { clearCache, getCacheSize, setPendingSidePanelTask } from './storage';
import type {
  DiagnosticsReport,
  ExecutionRequest,
  PortClientMessage,
  PortServerEvent,
} from './types';

export const STREAM_PORT_NAME = 'gloss-ai-stream';
export const OFFSCREEN_PORT_NAME = 'gloss-offscreen-stream';

export interface StreamHandle {
  cancel: () => void;
}

function isExtensionWindowContext(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.location !== 'undefined' &&
    window.location.protocol === 'chrome-extension:'
  );
}

/**
 * Executes a local Chrome Built-in AI capability with streaming updates.
 *
 * - Inside Popup / Side Panel (`chrome-extension://` Window): runs directly in-window
 *   for zero IPC overhead, full `[Exposed=Window]` Built-in AI visibility, and UserActivation.
 * - Inside Webpage Content Scripts: ensures the hidden `offscreen.html` Window host is alive
 *   via Background Service Worker and streams through a dedicated Port (falling back to the
 *   Service Worker port if Offscreen creation is unavailable).
 */
export function runLocalAIStream(
  payload: ExecutionRequest,
  onEvent: (event: PortServerEvent) => void,
): StreamHandle {
  if (isExtensionWindowContext()) {
    const controller = new AbortController();
    void executeCapability(payload, controller.signal, (event) => {
      if (!controller.signal.aborted) {
        onEvent(event);
      }
    });
    return {
      cancel: () => controller.abort(),
    };
  }

  let closed = false;
  let port: chrome.runtime.Port | null = null;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      port?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    port = null;
  };

  void (async () => {
    let targetPortName = STREAM_PORT_NAME;
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'GLOSS_ENSURE_OFFSCREEN',
      })) as { ok?: boolean } | undefined;
      if (res?.ok) {
        targetPortName = OFFSCREEN_PORT_NAME;
      }
    } catch {
      targetPortName = STREAM_PORT_NAME;
    }

    if (closed) return;

    try {
      port = chrome.runtime.connect({ name: targetPortName });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      onEvent({
        type: 'error',
        requestId: payload.requestId,
        code: 'RUNTIME_ERROR',
        message: `无法连接 Gloss 本地引擎：${message}`,
        hint: '如果刚刚重载了扩展，请刷新当前页面后重试。',
      });
      return;
    }

    port.onMessage.addListener((event: PortServerEvent) => {
      if (closed) return;
      onEvent(event);
      if (event.type === 'done' || event.type === 'error') {
        cleanup();
      }
    });

    port.onDisconnect.addListener(() => {
      if (!closed) {
        closed = true;
        onEvent({
          type: 'error',
          requestId: payload.requestId,
          code: 'RUNTIME_ERROR',
          message: '本地推理通道意外中断，请重试。',
        });
      }
    });

    const msg: PortClientMessage = { type: 'execute', payload };
    port.postMessage(msg);
  })();

  return {
    cancel: () => {
      if (closed) return;
      if (port) {
        try {
          const cancelMsg: PortClientMessage = { type: 'cancel', requestId: payload.requestId };
          port.postMessage(cancelMsg);
        } catch {
          // Ignore
        }
      }
      cleanup();
    },
  };
}

export function speakOffline(text: string, lang?: 'en-US' | 'zh-CN'): void {
  const clean = text.trim();
  if (!clean) return;
  const resolvedLang = lang ?? (/[\u4e00-\u9fff]/.test(clean) ? 'zh-CN' : 'en-US');

  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    chrome.runtime
      .sendMessage({ type: 'GLOSS_SPEAK', text: clean, lang: resolvedLang })
      .catch(() => fallbackSpeechSynthesis(clean, resolvedLang));
    return;
  }
  fallbackSpeechSynthesis(clean, resolvedLang);
}

function fallbackSpeechSynthesis(text: string, lang: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.96;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors
  }
}

export async function fetchDiagnostics(runBenchmark = false): Promise<DiagnosticsReport> {
  if (isExtensionWindowContext()) {
    const [apis, cacheEntries] = await Promise.all([
      chromeAIRuntime.probeAllCapabilities(),
      getCacheSize(),
    ]);

    const report: DiagnosticsReport = {
      timestamp: Date.now(),
      apis,
      activePools: chromeAIRuntime.activePoolSize,
      cacheEntries,
    };

    if (runBenchmark) {
      try {
        const bench = await chromeAIRuntime.runQuickBenchmark();
        report.benchmarkMs = bench.elapsedMs;
        report.benchmarkSample = bench.sample;
      } catch (err) {
        report.benchmarkSample = `测速失败：${err instanceof Error ? err.message : String(err)}`;
      }
    }

    return report;
  }

  return chrome.runtime.sendMessage({
    type: 'GLOSS_DIAGNOSTICS',
    runBenchmark,
  }) as Promise<DiagnosticsReport>;
}

export async function clearRemoteCache(): Promise<void> {
  await clearCache();
  try {
    await chrome.runtime.sendMessage({ type: 'GLOSS_CLEAR_CACHE' });
  } catch {
    // Ignore if no listener active
  }
}

export async function openGlossSettingsPage(): Promise<void> {
  if (isExtensionWindowContext() && typeof chrome !== 'undefined' && chrome.tabs?.create) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html#settings') });
    return;
  }
  await chrome.runtime.sendMessage({ type: 'GLOSS_OPEN_SETTINGS_TAB' });
}

export async function openGlossSidePanel(
  openTab?: 'workbench' | 'vocab' | 'settings',
): Promise<void> {
  if (openTab === 'settings') {
    await openGlossSettingsPage();
    return;
  }
  if (openTab) {
    await setPendingSidePanelTask({
      text: '',
      capability: 'auto',
      openTab,
      timestamp: Date.now(),
    });
  }
  await chrome.runtime.sendMessage({ type: 'GLOSS_OPEN_SIDEPANEL' });
}

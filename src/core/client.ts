import type {
  DiagnosticsReport,
  ExecutionRequest,
  PortClientMessage,
  PortServerEvent,
} from './types';

export const STREAM_PORT_NAME = 'gloss-ai-stream';

export interface StreamHandle {
  cancel: () => void;
}

/**
 * Opens a long-lived chrome.runtime.Port streaming channel to the Background Service Worker.
 * Works identically from Popup, Content Script (Shadow DOM), and Side Panel.
 */
export function runLocalAIStream(
  payload: ExecutionRequest,
  onEvent: (event: PortServerEvent) => void,
): StreamHandle {
  let closed = false;
  let port: chrome.runtime.Port | null = null;

  try {
    port = chrome.runtime.connect({ name: STREAM_PORT_NAME });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    onEvent({
      type: 'error',
      requestId: payload.requestId,
      code: 'RUNTIME_ERROR',
      message: `无法连接 Gloss 本地引擎：${message}`,
      hint: '如果刚刚重载了扩展，请刷新当前页面后重试。',
    });
    return { cancel: () => {} };
  }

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

  return {
    cancel: () => {
      if (closed || !port) return;
      try {
        const cancelMsg: PortClientMessage = { type: 'cancel', requestId: payload.requestId };
        port.postMessage(cancelMsg);
      } catch {
        // Ignore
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
  return chrome.runtime.sendMessage({
    type: 'GLOSS_DIAGNOSTICS',
    runBenchmark,
  }) as Promise<DiagnosticsReport>;
}

export async function clearRemoteCache(): Promise<void> {
  await chrome.runtime.sendMessage({ type: 'GLOSS_CLEAR_CACHE' });
}

export async function openGlossSidePanel(): Promise<void> {
  await chrome.runtime.sendMessage({ type: 'GLOSS_OPEN_SIDEPANEL' });
}

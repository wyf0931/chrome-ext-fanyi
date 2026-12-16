import { executeCapability } from '../core/capabilities/registry';
import { OFFSCREEN_PORT_NAME } from '../core/client';
import { clearCache } from '../core/storage';
import type { PortClientMessage, PortServerEvent } from '../core/types';

/**
 * Hidden chrome-extension:// Window host for Chrome Built-in AI APIs.
 *
 * Why Offscreen Document?
 * Chrome's Built-in AI APIs (especially Summarizer, Writer, Rewriter, Proofreader,
 * LanguageDetector, and some Prompt API builds) are [Exposed=Window] and are undefined
 * inside MV3 headless Service Workers. Running webpage-triggered streams inside this
 * dedicated Window context guarantees full access to Chrome's entire Built-in AI suite
 * while keeping our pre-warmed LanguageModel session pool alive across tabs.
 */
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== OFFSCREEN_PORT_NAME) return;

  const activeControllers = new Map<string, AbortController>();
  let disconnected = false;

  const safePost = (event: PortServerEvent) => {
    if (disconnected) return;
    try {
      port.postMessage(event);
    } catch {
      disconnected = true;
    }
  };

  port.onMessage.addListener((msg: PortClientMessage) => {
    if (msg.type === 'cancel') {
      activeControllers.get(msg.requestId)?.abort();
      activeControllers.delete(msg.requestId);
      return;
    }

    if (msg.type === 'execute') {
      for (const ctrl of activeControllers.values()) {
        ctrl.abort();
      }
      activeControllers.clear();

      const controller = new AbortController();
      const requestId = msg.payload.requestId;
      activeControllers.set(requestId, controller);

      void executeCapability(msg.payload, controller.signal, safePost).finally(() => {
        activeControllers.delete(requestId);
      });
    }
  });

  port.onDisconnect.addListener(() => {
    disconnected = true;
    for (const ctrl of activeControllers.values()) {
      ctrl.abort();
    }
    activeControllers.clear();
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'GLOSS_CLEAR_CACHE') {
    void clearCache().then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

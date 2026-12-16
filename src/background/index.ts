import { chromeAIRuntime } from '../core/ai/runtime';
import { executeCapability } from '../core/capabilities/registry';
import { STREAM_PORT_NAME } from '../core/client';
import { clearCache, getCacheSize, setPendingSidePanelTask } from '../core/storage';
import type {
  CapabilityId,
  ContentTriggerMessage,
  DiagnosticsReport,
  PortClientMessage,
  PortServerEvent,
} from '../core/types';

const MENU_IDS = {
  PARENT: 'gloss-root-menu',
  TRANSLATE: 'gloss-menu-translate',
  SUMMARIZE: 'gloss-menu-summarize',
  OUTLINE: 'gloss-menu-outline',
} as const;

function registerContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_IDS.PARENT,
      title: 'Gloss · 本地 AI',
      contexts: ['selection'],
    });

    chrome.contextMenus.create({
      id: MENU_IDS.TRANSLATE,
      parentId: MENU_IDS.PARENT,
      title: '翻译 / 查词 "%s"',
      contexts: ['selection'],
    });

    chrome.contextMenus.create({
      id: MENU_IDS.SUMMARIZE,
      parentId: MENU_IDS.PARENT,
      title: '提炼要点 / 摘要',
      contexts: ['selection'],
    });

    chrome.contextMenus.create({
      id: MENU_IDS.OUTLINE,
      parentId: MENU_IDS.PARENT,
      title: '提取结构大纲 (Outline)',
      contexts: ['selection'],
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  registerContextMenus();
});

/**
 * Triggers the in-page Shadow DOM floating card.
 * If the current tab is a restricted Chrome URL (chrome://, Chrome Web Store, PDF viewer)
 * where content scripts cannot run, gracefully falls back to opening Chrome's Side Panel
 * with the selected text preloaded.
 */
async function triggerTabAction(
  tab: chrome.tabs.Tab | undefined,
  capability: CapabilityId | 'auto',
  selectionText?: string,
): Promise<void> {
  if (!tab?.id) return;

  const message: ContentTriggerMessage = {
    type: 'GLOSS_TRIGGER',
    capability,
    text: selectionText,
  };

  try {
    await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    // Restricted page or tab loaded prior to extension install -> graceful Side Panel fallback
    if (selectionText?.trim()) {
      await setPendingSidePanelTask({
        text: selectionText.trim(),
        capability,
        pageTitle: tab.title,
        timestamp: Date.now(),
      });
    }
    if (chrome.sidePanel?.open && tab.windowId !== undefined) {
      try {
        await chrome.sidePanel.open({ windowId: tab.windowId });
      } catch {
        // Ignore if side panel could not open without direct gesture
      }
    }
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const text = info.selectionText?.trim();
  if (!text) return;

  if (info.menuItemId === MENU_IDS.TRANSLATE) {
    void triggerTabAction(tab, 'auto', text);
  } else if (info.menuItemId === MENU_IDS.SUMMARIZE) {
    void triggerTabAction(tab, 'summarize', text);
  } else if (info.menuItemId === MENU_IDS.OUTLINE) {
    void triggerTabAction(tab, 'outline', text);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'translate-selection') return;
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await triggerTabAction(activeTab, 'auto');
});

/**
 * Long-lived Port streaming hub for Popup, Content Script Shadow DOM Popover, and Side Panel.
 * Keeps MV3 Service Worker active during streaming and guarantees AbortController cleanup.
 */
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== STREAM_PORT_NAME) return;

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
      // Abort any previous in-flight request on this port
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

/**
 * Auxiliary RPC messages: Offline TTS, Built-in AI Diagnostics, Cache Reset, Side Panel trigger.
 */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'GLOSS_SPEAK') {
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    const lang = typeof msg.lang === 'string' ? msg.lang : 'en-US';
    if (text && chrome.tts?.speak) {
      chrome.tts.stop();
      chrome.tts.speak(text, {
        lang,
        rate: 0.96,
      });
    }
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'GLOSS_DIAGNOSTICS') {
    void (async () => {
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

      if (msg.runBenchmark) {
        try {
          const bench = await chromeAIRuntime.runQuickBenchmark();
          report.benchmarkMs = bench.elapsedMs;
          report.benchmarkSample = bench.sample;
        } catch (err) {
          report.benchmarkSample = `测速失败：${err instanceof Error ? err.message : String(err)}`;
        }
      }

      sendResponse(report);
    })();
    return true;
  }

  if (msg.type === 'GLOSS_CLEAR_CACHE') {
    void clearCache().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'GLOSS_OPEN_SIDEPANEL') {
    void (async () => {
      const windowId = sender.tab?.windowId;
      if (chrome.sidePanel?.open) {
        if (windowId !== undefined) {
          await chrome.sidePanel.open({ windowId });
        } else {
          const current = await chrome.windows.getCurrent();
          if (current.id !== undefined) {
            await chrome.sidePanel.open({ windowId: current.id });
          }
        }
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  return false;
});

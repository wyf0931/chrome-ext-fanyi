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
  SELECTION_PARENT: 'gloss-selection-menu',
  TRANSLATE: 'gloss-menu-translate',
  SUMMARIZE: 'gloss-menu-summarize',
  OUTLINE: 'gloss-menu-outline',
  PAGE_PARENT: 'gloss-page-menu',
  PAGE_SUMMARIZE: 'gloss-page-summarize',
  PAGE_OUTLINE: 'gloss-page-outline',
} as const;

let creatingOffscreen: Promise<boolean> | null = null;

async function ensureOffscreenDocument(): Promise<boolean> {
  if (!chrome.offscreen?.createDocument) return false;

  try {
    if (chrome.runtime.getContexts) {
      const existing = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType],
      });
      if (existing.length > 0) return true;
    }

    if (creatingOffscreen) {
      return await creatingOffscreen;
    }

    creatingOffscreen = (async () => {
      try {
        await chrome.offscreen.createDocument({
          url: 'offscreen.html',
          reasons: [chrome.offscreen.Reason.DOM_SCRAPING],
          justification:
            'Run Chrome Built-in AI Window-exposed APIs (LanguageModel, Summarizer) locally for webpage triggers.',
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('single offscreen')) {
          return true;
        }
        return false;
      } finally {
        creatingOffscreen = null;
      }
    })();

    return await creatingOffscreen;
  } catch {
    return false;
  }
}

function registerContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    // 1. Selection actions (translate / dictionary / summarize / outline)
    chrome.contextMenus.create({
      id: MENU_IDS.SELECTION_PARENT,
      title: 'Gloss · 本地 AI',
      contexts: ['selection'],
    });

    chrome.contextMenus.create({
      id: MENU_IDS.TRANSLATE,
      parentId: MENU_IDS.SELECTION_PARENT,
      title: '翻译 / 查词 "%s"',
      contexts: ['selection'],
    });

    chrome.contextMenus.create({
      id: MENU_IDS.SUMMARIZE,
      parentId: MENU_IDS.SELECTION_PARENT,
      title: '提炼选中要点 / 摘要',
      contexts: ['selection'],
    });

    chrome.contextMenus.create({
      id: MENU_IDS.OUTLINE,
      parentId: MENU_IDS.SELECTION_PARENT,
      title: '提取选中结构大纲 (Outline)',
      contexts: ['selection'],
    });

    // 2. Full-page reading actions (when user right-clicks anywhere without selecting text)
    chrome.contextMenus.create({
      id: MENU_IDS.PAGE_PARENT,
      title: 'Gloss · 本地 AI',
      contexts: ['page'],
    });

    chrome.contextMenus.create({
      id: MENU_IDS.PAGE_SUMMARIZE,
      parentId: MENU_IDS.PAGE_PARENT,
      title: '总结当前网页要点',
      contexts: ['page'],
    });

    chrome.contextMenus.create({
      id: MENU_IDS.PAGE_OUTLINE,
      parentId: MENU_IDS.PAGE_PARENT,
      title: '提取当前网页大纲 (Outline)',
      contexts: ['page'],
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
 * Pre-warms offscreen Window host in parallel, and gracefully falls back to Chrome's Side Panel
 * on restricted pages (chrome://, Chrome Web Store, built-in PDF viewer).
 */
async function triggerTabAction(
  tab: chrome.tabs.Tab | undefined,
  capability: CapabilityId | 'auto',
  selectionText?: string,
  source: 'selection' | 'page' = 'selection',
): Promise<void> {
  if (!tab?.id) return;

  // Spin up offscreen Window host right away so it's hot before Content Script connects
  void ensureOffscreenDocument();

  const message: ContentTriggerMessage = {
    type: 'GLOSS_TRIGGER',
    capability,
    text: selectionText,
    source,
  };

  try {
    await chrome.tabs.sendMessage(tab.id, message);
  } catch {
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
        // Ignore if side panel could not open
      }
    }
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_IDS.PAGE_SUMMARIZE) {
    void triggerTabAction(tab, 'summarize', undefined, 'page');
    return;
  }
  if (info.menuItemId === MENU_IDS.PAGE_OUTLINE) {
    void triggerTabAction(tab, 'outline', undefined, 'page');
    return;
  }

  const text = info.selectionText?.trim();
  if (!text) return;

  if (info.menuItemId === MENU_IDS.TRANSLATE) {
    void triggerTabAction(tab, 'auto', text, 'selection');
  } else if (info.menuItemId === MENU_IDS.SUMMARIZE) {
    void triggerTabAction(tab, 'summarize', text, 'selection');
  } else if (info.menuItemId === MENU_IDS.OUTLINE) {
    void triggerTabAction(tab, 'outline', text, 'selection');
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'translate-selection') return;
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await triggerTabAction(activeTab, 'auto', undefined, 'selection');
});

/**
 * Fallback Service Worker streaming port (used only if Offscreen Document is unavailable).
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
 * Auxiliary RPC messages: Offscreen creation, Offline TTS, Diagnostics fallback, Cache, Side Panel.
 */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'GLOSS_ENSURE_OFFSCREEN') {
    void ensureOffscreenDocument().then((ok) => sendResponse({ ok }));
    return true;
  }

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

  if (msg.type === 'GLOSS_OPEN_SETTINGS_TAB') {
    void chrome.tabs
      .create({ url: chrome.runtime.getURL('sidepanel.html#settings') })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'GLOSS_OPEN_SIDEPANEL') {
    void (async () => {
      try {
        const windowId = sender.tab?.windowId;
        if (chrome.sidePanel?.open) {
          if (windowId !== undefined) {
            await chrome.sidePanel.open({ windowId });
            sendResponse({ ok: true });
            return;
          }
          const current = await chrome.windows.getCurrent();
          if (current.id !== undefined) {
            await chrome.sidePanel.open({ windowId: current.id });
            sendResponse({ ok: true });
            return;
          }
        }
      } catch {
        // sidePanel.open() requires a synchronous user gesture; fall back cleanly to an extension tab
      }
      try {
        await chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel.html') });
        sendResponse({ ok: true });
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  return false;
});

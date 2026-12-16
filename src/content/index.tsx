import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { extractSurroundingSentence } from '../core/router';
import { getSettings } from '../core/storage';
import type { CapabilityId, ContentTriggerMessage } from '../core/types';
import shadowCss from '../ui/styles.css?inline';
import { PopoverApp, type PopoverTriggerPayload } from './PopoverApp';

const HOST_ID = 'gloss-local-ai-popover-host';

let shadowHost: HTMLDivElement | null = null;
let reactRoot: Root | null = null;
let lastPointerRect: PopoverTriggerPayload['anchorRect'] = {
  left: 80,
  top: 80,
  right: 120,
  bottom: 100,
  width: 40,
  height: 20,
};

// Track pointer position gently so context menu clicks always have a reliable anchor fallback
document.addEventListener(
  'contextmenu',
  (e) => {
    lastPointerRect = {
      left: e.clientX,
      top: e.clientY,
      right: e.clientX + 4,
      bottom: e.clientY + 18,
      width: 4,
      height: 18,
    };
  },
  true,
);

function getSelectionSnapshot(explicitText?: string): {
  text: string;
  contextSentence?: string;
  anchorRect: PopoverTriggerPayload['anchorRect'];
} {
  const selection = window.getSelection();
  const liveText = selection?.toString().trim() ?? '';
  const text = (explicitText || liveText).trim();

  let anchorRect = lastPointerRect;
  let contextSentence: string | undefined;

  if (selection && selection.rangeCount > 0) {
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      anchorRect = {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    }

    // Walk up to nearest paragraph/block ancestor to capture surrounding context sentence
    const containerNode = range.commonAncestorContainer;
    const element =
      containerNode.nodeType === Node.ELEMENT_NODE
        ? (containerNode as Element)
        : containerNode.parentElement;

    const blockEl =
      element?.closest('p, li, blockquote, td, dd, h1, h2, h3, h4, article, section, div') ??
      element;

    const blockText = blockEl?.textContent?.trim();
    if (blockText && text) {
      contextSentence = extractSurroundingSentence(blockText, text);
    }
  }

  return { text, contextSentence, anchorRect };
}

function unmountPopover(): void {
  if (reactRoot) {
    reactRoot.unmount();
    reactRoot = null;
  }
  if (shadowHost) {
    shadowHost.remove();
    shadowHost = null;
  }
}

function mountPopover(payload: PopoverTriggerPayload): void {
  if (!shadowHost) {
    shadowHost = document.createElement('div');
    shadowHost.id = HOST_ID;
    shadowHost.style.all = 'initial';
    shadowHost.style.position = 'fixed';
    shadowHost.style.top = '0';
    shadowHost.style.left = '0';
    shadowHost.style.zIndex = '2147483647';

    const shadow = shadowHost.attachShadow({ mode: 'open' });

    // Inject Tailwind + Gloss design tokens strictly inside Shadow DOM
    const styleEl = document.createElement('style');
    styleEl.textContent = shadowCss;
    shadow.appendChild(styleEl);

    const mountPoint = document.createElement('div');
    shadow.appendChild(mountPoint);

    document.documentElement.appendChild(shadowHost);
    reactRoot = createRoot(mountPoint);
  }

  reactRoot?.render(
    <React.StrictMode>
      <PopoverApp payload={payload} onClose={unmountPopover} />
    </React.StrictMode>,
  );
}

function extractMainPageText(maxChars = 9000): string {
  const root =
    document.querySelector('article') ??
    document.querySelector('main') ??
    document.querySelector('[role="main"]') ??
    document.body;

  if (!root) return '';

  const clone = root.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll('script, style, noscript, nav, footer, aside, iframe, svg, button')
    .forEach((el) => el.remove());

  const raw = (clone.innerText || clone.textContent || '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, maxChars)}\n…`;
}

function triggerInPage(
  capability: CapabilityId | 'auto',
  explicitText?: string,
  source: 'selection' | 'page' = 'selection',
): void {
  if (source === 'page') {
    const pageText = extractMainPageText();
    if (!pageText) return;
    mountPopover({
      text: pageText,
      capability,
      pageTitle: document.title,
      pageUrl: window.location.href,
      anchorRect: {
        left: Math.max(16, window.innerWidth - 420),
        top: 20,
        right: Math.max(16, window.innerWidth - 420),
        bottom: 20,
        width: 0,
        height: 0,
      },
    });
    return;
  }

  const snapshot = getSelectionSnapshot(explicitText);
  if (!snapshot.text) return;

  mountPopover({
    text: snapshot.text,
    capability,
    contextSentence: snapshot.contextSentence,
    pageTitle: document.title,
    pageUrl: window.location.href,
    anchorRect: snapshot.anchorRect,
  });
}

// Listen for Context Menu & Keyboard Shortcut triggers from Background Service Worker
chrome.runtime.onMessage.addListener((msg: ContentTriggerMessage, _sender, sendResponse) => {
  if (msg?.type === 'GLOSS_TRIGGER') {
    triggerInPage(msg.capability, msg.text, msg.source ?? 'selection');
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

// Optional power-user gesture: Option/Alt + Double-Click a word to look up immediately (off by default)
document.addEventListener('dblclick', (e) => {
  if (!e.altKey) return;
  if (shadowHost && e.composedPath().includes(shadowHost)) return;
  void getSettings().then((settings) => {
    if (!settings.altDoubleClickLookup) return;
    const selected = window.getSelection()?.toString().trim();
    if (selected) {
      triggerInPage('auto', selected);
    }
  });
});

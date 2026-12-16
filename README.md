# Gloss（译境）— 100% 本地驱动的 Chrome Built-in AI 扩展

> 一款零云端 API 依赖、拒绝机翻味的本地大模型 Chrome 扩展。基于 Chrome 内置 **Gemini Nano（Prompt API）** 与 **Summarizer API**，将「地道中英互译」「语境感知查词」「要点摘要」与「结构大纲」融为一套轻量、克制、可扩展的原生级工具。

## 核心特性

- **100% 端侧本地推理**：直接驱动 Chrome 内置 **`LanguageModel`（Gemini Nano）** 与 **`Summarizer`** API，不调用任何第三方云端 API，并**刻意避开谷歌机翻引擎（`Translator` API）**。
- **三入口无缝流转**：
  1. **点击插件图标（Toolbar Popup）**：打开即自动聚焦，`Enter` 即译；自动识别中英互译方向与查词/译文形态，支持 `自然地道 / 专业精准 / 简洁克制` 三档语气一键重译。
  2. **网页右键原地浮窗（Shadow DOM Popover）**：选中任意网页文本 → 右键 `Gloss · 本地 AI` → 在选区旁弹出完全样式隔离的悬浮卡，支持拖拽、钉住（Pin）、`Esc` 关闭；在 `chrome://` 等受限页面自动降级至 Side Panel。
  3. **语境感知查单词（Context-Aware Dictionary）**：网页右键查词时静默提取所在上下文原句，卡片顶部高亮给出**当前语境下的最精准释义**，配合 IPA 音标、系统离线发音（`chrome.tts`）、词性释义、双语例句与可点击链式近义词。
- **面向 Chrome Built-in AI 全家桶的可扩展架构**：
  - 已内置 **翻译 / 查词**、**提炼摘要（优先原生 `Summarizer` API，中文无缝衔接 Gemini Nano）**、**结构大纲（Outline）**。
  - 侧边栏内置 **Chrome Built-in AI 能力诊断矩阵**，实时探测 `LanguageModel`、`Summarizer`、`Rewriter`、`Writer`、`Proofreader`、`LanguageDetector` 六大官方端侧 API 状态并支持一键本地推理测速。
  - 新增能力只需在 `src/core/capabilities/registry.ts` 注册一个模块即可自动接入弹窗、浮窗与右键菜单。

## 本地构建与安装

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

1. 打开 Chrome 访问 `chrome://extensions`。
2. 开启右上角 **开发者模式（Developer mode）**。
3. 点击 **加载已解压的扩展程序（Load unpacked）**，选择本项目生成的 `dist/` 目录。

> **模型自检**：打开插件侧边栏 →「诊断与设置」→ 点击「实测本地推理」，即可验证本地 Gemini Nano 延迟与各 Built-in AI API 就绪状态。如遇未开启提示，可在 `chrome://flags` 中确认 `#prompt-api-for-gemini-nano` 与 `#optimization-guide-on-device-model` 已启用。

## 架构概览

```text
src/
├── core/
│   ├── ai/
│   │   ├── chrome-ai.d.ts      # Chrome Built-in AI (138+ & legacy) 类型定义
│   │   └── runtime.ts          # 预热 Session Pool (clone)、Summarizer 适配、六大 API 探针
│   ├── capabilities/
│   │   └── registry.ts         # 可扩展能力注册表（translate / dictionary / summarize / outline）
│   ├── prompts.ts              # 针对端侧 4B 模型调优的去机翻味 Prompt 与结构化 JSON 解析器
│   ├── router.ts               # <1ms 本地语种识别、词/句分流与上下文原句提取
│   ├── storage.ts              # 本地 LRU 缓存（<5ms 复查）、生词本与偏好设置
│   └── client.ts               # 统一 Port 流式通信与离线 TTS 客户端
├── background/index.ts         # MV3 Service Worker：右键菜单、快捷键、Port 流式调度、受限页兜底
├── content/                    # 网页选区语境提取 + Shadow DOM 隔离浮窗 (IIFE 单文件打包)
├── popup/                      # 点击扩展图标弹出的双态智能变形对话框
├── sidepanel/                  # 长文工作台 + 本地生词本（支持导出 Markdown）+ 诊断与设置
└── ui/                         # Crisp Paper / Obsidian Slate 设计系统与共享双态组件
```

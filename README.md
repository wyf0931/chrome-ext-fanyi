# Gloss（译境）— 多引擎本地 & BYOK Chrome AI 翻译与阅读扩展

> 一款拒绝机翻味、支持 **本地模型 + OpenAI 兼容协议 BYOK** 自由切换的 Chrome 扩展。把「地道中英互译」「语境感知查词」「网页要点摘要」与「结构大纲提取」打磨成克制、快速的原生级阅读工具。

## 三引擎架构（自由切换，零第三方中转）

1. **OpenAI 兼容协议（BYOK）** — 普适开箱首选
   - 内置 **DeepSeek / OpenAI / Google Gemini / OpenRouter / 自定义端点** 一键预设，支持标准 `/chat/completions` SSE 流式输出、一键拉取模型列表与连接测速。
   - API Key 仅存储在本地 `chrome.storage.local`，直连目标模型服务，不经任何中转服务器。
2. **本机模型服务（Ollama / LM Studio）** — 100% 离线最强本地体验
   - 直连 `http://localhost:11434/v1`（Ollama）或 `http://localhost:1234/v1`（LM Studio），支持一键扫描本机已安装模型（如 `qwen2.5:7b`、`qwen3:8b`、`gemma3:4b`）。
3. **Chrome 内置模型（Gemini Nano + Summarizer API）** — 免配置实验性端侧引擎
   - 预热会话池（`baseSession.clone()`）+ Window / Offscreen Document 宿主 + 6 大 Chrome Built-in AI 能力诊断矩阵。
   - 支持 **本地引擎不可用时自动无缝回退至 BYOK**。

## 核心场景

- **点击插件图标（Toolbar Popup / `⌘⇧L`）**：打开即聚焦输入框，`Enter` 即译；自动识别单词（词典精排态）与句子段落（译文流式态）；底部一键切换引擎，支持 `自然地道 / 专业精准 / 简洁克制` 三档语气。
- **网页右键原地浮窗（Shadow DOM Popover）**：
  - 划词右键 → `Gloss · 本地 AI → 翻译 / 查词 / 提炼要点 / 提取大纲`，在选区旁弹出完全样式隔离的悬浮卡（支持拖拽、钉住、`Esc` 关闭），并静默抓取上下文原句实现**一词多义语境消歧**；
  - 空白处右键 → 一键 **总结当前网页要点** 或 **提取当前网页大纲**；
  - 在 `chrome://` 等受限页面自动热接管至 Side Panel。
- **侧边栏工作台（Side Panel）**：长文处理、本地生词本（支持搜索、离线发音与导出 Markdown）以及多引擎配置与测速。

## 本地构建与安装

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

1. 打开 Chrome 访问 `chrome://extensions`，开启右上角 **开发者模式**。
2. 点击 **加载已解压的扩展程序**，选择本项目生成的 `dist/` 目录。
3. 打开插件侧边栏 → **「模型与设置」**：
   - 使用云端 BYOK：选择 DeepSeek / OpenAI / Gemini 等预设，填入自己的 API Key，点 **「测试连接」** 即可使用；
   - 使用本机 Ollama：选择 **「本机服务」**，点 **「发现本机模型」** 并测试连接（如遇 Ollama 403 跨域拦截，运行 `launchctl setenv OLLAMA_ORIGINS "*"` 并重启 Ollama）。

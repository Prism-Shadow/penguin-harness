<p align="center">
  <img src="packages/landing/public/penguin-logo.svg" alt="PenguinHarness 标志" width="88" />
</p>

# PenguinHarness - Self-Evolving Harness OS for RSI

[![GitHub Repo stars](https://img.shields.io/github/stars/Prism-Shadow/penguin-harness?style=social)](https://github.com/Prism-Shadow/penguin-harness/stargazers)
[![GitHub last commit](https://img.shields.io/github/last-commit/Prism-Shadow/penguin-harness)](https://github.com/Prism-Shadow/penguin-harness/commits/main)
[![GitHub contributors](https://img.shields.io/github/contributors/Prism-Shadow/penguin-harness?color=orange)](https://github.com/Prism-Shadow/penguin-harness/graphs/contributors)
[![CI](https://github.com/Prism-Shadow/penguin-harness/actions/workflows/ci.yml/badge.svg)](https://github.com/Prism-Shadow/penguin-harness/actions/workflows/ci.yml)
[![NPM](https://img.shields.io/npm/v/@prismshadow/penguin-core)](https://www.npmjs.com/package/@prismshadow/penguin-core)
[![协议：Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

[English](README.md) | 简体中文

**Agent 应用的统一自进化底座，成本降低几十倍。**

PenguinHarness 是一个 Harness OS：你的 Agent 应用跑在同一个底座上，共享模型 Token 与 Agent Memory，并在模型不变的前提下自我进化；提供桌面端、Web App、CLI 和 SDK。

📖 文档：[penguin.ooo/docs](https://penguin.ooo/docs/)

⬇️ 下载：[penguin.ooo/download](https://penguin.ooo/download)，支持 macOS、Windows 和 Linux

设计：每一项设计决策都是 [`rfcs/`](rfcs/) 下的一份 RFC，索引见 [penguin.ooo/rfcs](https://penguin.ooo/rfcs/)。

在用编码 Agent？本仓库的开发 Skill 在 [`.agents/skills/`](.agents/skills/) 下，Claude Code 通过 `.claude` 软链接直接加载。

📢 关注我们的 [![X](https://img.shields.io/badge/X-code%5Fhiyouga-000000?logo=x&logoColor=white)](https://x.com/code_hiyouga)，或加入 [![Discord](https://img.shields.io/badge/Discord-join%20chat-5865F2?logo=discord&logoColor=white)](https://discord.gg/eFHKqqcU3D) 与[微信群](https://github.com/Prism-Shadow/penguin-harness-community/blob/main/assets/wechat/penguin.jpg)

[![PenguinHarness 宣传片：在同一个 Harness OS 上管理、调优和定制 Agent 应用（2:10）](assets/readme/promo-poster-zh.jpg)](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/download/v10/penguinharness-promo-zh-v10-720p.mp4)

PenguinHarness 宣传片（2:10，720p）。[全部版本与字幕](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/tag/v10) · [English cut](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/download/v10/penguinharness-promo-en-v10-720p.mp4)

## 为什么选择 PenguinHarness？

- 🧩 **Harness OS**：在同一个底座上管理**众多 Agent 应用**，统一调度它们的模型 Token 与 Agent Memory。

- 🔁 **自进化**：开箱即用 **20+ 种 RSI 算法**，一句话启动调优，不到 2 美元，Harness 本身的运行成本也**低几十倍**。

- ✨ **一句话一个应用**：描述一个 **Agent 应用**，它就装进应用中心，想改哪里接着说，**热更新**无需重启。

## 功能

### 浏览器自动化

Agent 操作**桌面端的内置浏览器或你自己的 Chrome**（经 [PenguinHarness Browser](https://chromewebstore.google.com/detail/penguinharness-browser/dodgfhpcbmkjfcbgnoidablfgjjhhmgp) 扩展），读页面用文本，每一步只花**很少的 Token**。（[教程](https://penguin.ooo/blog/let-agents-use-the-browser)）

![Agent 在浏览器面板里阅读 PenguinHarness 博客](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-browser-zh.png)

### 应用中心与插件市场

所有 Agent 应用都在**同一个应用中心**里，**插件市场**负责安装和分享应用、Skill 与钩子。（[文档](https://penguin.ooo/docs/skills)）

![应用中心：模型库、插件、机器、自进化工作台与各个 Agent 应用](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-20-app-center-zh.png)

### 自进化工作台

Optimizer 与并行的 Evaluator 在 Benchmark 上**改进 Agent 的提示词与 Skill**，**分数更高才保留**新版本。（[文档](https://penguin.ooo/docs/self-evolution-workbench)）

![一个 Benchmark 的分数图：三个 Agent 随版本一路攀升](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-benchmark-detail-zh.png)

### 成本只要几十分之一

复杂数据分析上**准确率最高**，成本是 **Claude Code 的 1/70**；代码任务上与 OpenAI Codex 持平，成本是**它的 1/58**。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/benchmark-dark.svg" />
  <img src="assets/readme/benchmark-light.svg" alt="Benchmark：PenguinHarness 在数据分析套件上领先，在编程上与 OpenAI Codex 打平，成本只有两家竞品的一小部分" />
</picture>

此外还内置：[远程机器](https://penguin.ooo/blog/run-agents-on-remote-machines)、[公司模式](https://penguin.ooo/docs/company-mode)、[电脑操控](https://penguin.ooo/docs/computer-use)、[Skill、钩子与 MCP](https://penguin.ooo/docs/tools#mcp-servers)、[Agent API](https://penguin.ooo/docs/agent-api)、[聊天应用机器人](https://penguin.ooo/docs/remote-control)、[定时任务](https://penguin.ooo/docs/schedules)和[成本中心](https://penguin.ooo/docs/usage)。

## 支持的模型

重点支持以下模型系列。应用的**模型库**列出每个型号与服务商；自定义 OpenAI 协议端点还可接入 1000+ 个模型。

| 模型 | 服务商 |
| --- | --- |
| GPT 6.2 | OpenAI, OpenRouter |
| Claude 5.5 | Anthropic, OpenRouter, OpenCode Go |
| Gemini 4 | Google Gemini, OpenRouter, Penguin Go, OpenCode Go |
| Grok 4.7 | OpenRouter, OpenCode Go |
| Qwen 4 Max | TokenDance, JellyToken, OpenCode Go |
| DeepSeek V4.1 | DeepSeek, OpenRouter, Fireworks AI, SiliconFlow, Atlas Cloud, Runcrate, JellyToken, TokenDance, Penguin Go, OpenCode Go, Qwen Token Plan, Qwen Pay-As-You-Go, ModelScope |
| Kimi K3.1 | Moonshot AI, OpenRouter, TokenDance, OpenCode Go |
| GLM 5.4 | Z.AI, OpenRouter, TokenDance, Qwen Pay-As-You-Go |
| MiniMax M4 | MiniMax, OpenRouter, TokenDance, Qwen Pay-As-You-Go |
| Hy4 | OpenRouter, TokenDance, OpenCode Go, SiliconFlow |

## 安装

**桌面端**：从 [penguin.ooo/download](https://penguin.ooo/download) 下载（macOS 11+、Windows 10+、Linux x64），打开即已登录，无需终端。

**服务器与 CLI**：

```bash
curl -fsSL https://penguin.ooo/install.sh | sh    # Linux / macOS
irm https://penguin.ooo/install.ps1 | iex         # Windows（PowerShell）
npm install -g @prismshadow/penguin-cli           # npm，Node >= 24
```

[Docker](https://penguin.ooo/docs/quickstart-docker) 与[离线安装](https://penguin.ooo/docs/quickstart-cli#offline-install)见文档。

## 快速开始

```bash
penguin web     # 在 http://127.0.0.1:7364 打开 Web App，并给出首次登录链接
penguin chat    # 在终端里对话
penguin run -m "分析 data.csv，输出季度销售额"   # 单次任务
```

在**模型库**页面添加模型。桌面端和 CLI 共用 `~/.penguin/data`。要嵌入引擎，见 [SDK 快速上手](https://penguin.ooo/docs/quickstart-sdk)。

## 参与开发

```bash
pnpm install && pnpm build   # 先构建：core 的导出指向 dist/
pnpm dev                     # 服务端 + Web 一起启动
```

开发命令、质量门禁、仓库布局和 changelog 规则见 [CONTRIBUTING.md](.github/CONTRIBUTING.md)。

## 贡献者

[![PenguinHarness 贡献者](https://contrib.rocks/image?repo=Prism-Shadow/penguin-harness)](https://github.com/Prism-Shadow/penguin-harness/graphs/contributors)

## 引用

```bibtex
@software{penguinharness2026,
  author  = {{PrismShadow Team}},
  title   = {PenguinHarness: Efficient Self-Improving Harness for Everyone},
  year    = {2026},
  url     = {https://github.com/Prism-Shadow/penguin-harness},
  license = {Apache-2.0}
}
```

## 协议

[Apache-2.0](LICENSE) © 2026 Prism Shadow。随附的第三方软件（如 [MinGit](https://github.com/git-for-windows/git) 与 [GenericAgent](https://github.com/lsdefine/genericagent)）见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

## 维护团队

**组织**：PrismShadow AI、清和乐章

**维护成员**：Yaowei Zheng（LlamaFactory、PrismShadow）、Yangxi Xiang、Junhao Hu、Leijun Zhou（PrismShadow）、Zhihao Liu（PrismShadow）、Xiang Qu（PrismShadow）、Hengjin Dou（PrismShadow）、Ning Wang（清和乐章）、Ming Lu（清和乐章）

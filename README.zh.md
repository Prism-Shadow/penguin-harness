<p align="center">
  <img src="packages/landing/public/penguin-logo.svg" alt="PenguinHarness 标志" width="88" />
</p>

<h1 align="center">PenguinHarness</h1>

<p align="center"><strong>Self-Evolving Harness OS for RSI</strong><br />Agent 应用的统一自进化底座，成本降低几十倍</p>

<p align="center">
  <a href="https://penguin.ooo/download">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/readme/download-zh-dark.svg" />
      <img src="assets/readme/download-zh-light.svg" alt="下载应用" height="44" />
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@prismshadow/penguin-core"><img src="https://img.shields.io/npm/v/@prismshadow/penguin-core" alt="npm 版本" /></a>
  <a href="https://github.com/Prism-Shadow/penguin-harness/actions/workflows/ci.yml"><img src="https://github.com/Prism-Shadow/penguin-harness/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/Prism-Shadow/penguin-harness/actions/workflows/pages.yml"><img src="https://github.com/Prism-Shadow/penguin-harness/actions/workflows/pages.yml/badge.svg" alt="部署站点" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="协议：Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2024-brightgreen" alt="Node >= 24" />
</p>

<p align="center">
  <a href="https://penguin.ooo/"><img src="https://img.shields.io/badge/Website-penguin.ooo-1f6feb?logo=googlechrome&logoColor=white" alt="网站" /></a>
  <a href="https://penguin.ooo/docs/"><img src="https://img.shields.io/badge/Docs-penguin.ooo%2Fdocs-1f6feb?logo=readthedocs&logoColor=white" alt="文档" /></a>
  <a href="https://penguin.ooo/blog"><img src="https://img.shields.io/badge/Blog-penguin.ooo%2Fblog-1f6feb?logo=rss&logoColor=white" alt="博客" /></a>
</p>

<p align="center">
  <a href="https://discord.gg/eFHKqqcU3D"><img src="https://img.shields.io/badge/Discord-join%20chat-5865F2?logo=discord&logoColor=white" alt="Discord" /></a>
  <a href="https://x.com/code_hiyouga"><img src="https://img.shields.io/badge/X-code%5Fhiyouga-000000?logo=x&logoColor=white" alt="X（Twitter）" /></a>
  <a href="https://github.com/Prism-Shadow/penguin-harness-community/blob/main/assets/wechat/penguin.jpg"><img src="https://img.shields.io/badge/WeChat-user%20group-07C160?logo=wechat&logoColor=white" alt="微信" /></a>
  <a href="https://gitcode.com/Prism-Shadow/penguin-harness"><img src="https://gitcode.com/Prism-Shadow/penguin-harness/star/badge.svg" alt="GitCode 星标数" /></a>
</p>

<p align="center">
  <a href="https://www.producthunt.com/products/penguinharness?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-penguinharness" target="_blank" rel="noopener noreferrer"><img alt="PenguinHarness - 让 Agent 自主构建更好的 Agent，只需 $0.02 | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1202577&amp;theme=light&amp;t=1784804711946" /></a>
  <a href="https://watcha.cn/products/penguinharness" target="_blank" rel="noopener noreferrer"><img alt="PenguinHarness 观猹徽章" width="250" src="https://watcha.cn/api/v2/products/penguinharness/badge?style=1&amp;dark=false" /></a>
</p>

<p align="center"><a href="README.md">English</a> | 简体中文</p>

[![PenguinHarness 宣传片：在同一个 Harness OS 上管理、调优和定制 Agent 应用（2:10）](assets/readme/promo-poster-zh.jpg)](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/download/v10/penguinharness-promo-zh-v10-720p.mp4)

PenguinHarness 宣传片（2:10，720p）。[全部版本与字幕](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/tag/v10) · [English cut](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/download/v10/penguinharness-promo-en-v10-720p.mp4)

## 为什么选择 PenguinHarness？

PenguinHarness 是一个 Harness OS：你的 Agent 应用跑在同一个底座上，共享模型 Token 与 Agent Memory，并在模型不变的前提下自我进化；提供桌面端、Web App、CLI 和 SDK。

- 🧩 **Harness OS**：在同一个底座上管理**众多 Agent 应用**，统一调度它们的模型 Token 与 Agent Memory。

- 🔁 **自进化**：开箱即用 **20+ 种 RSI 算法**，一句话启动调优，不到 2 美元，Harness 本身的运行成本也**低几十倍**。

- ✨ **一句话一个应用**：描述一个 **Agent 应用**，它就装进应用中心，想改哪里接着说，**热更新**无需重启。

## 功能

| 功能 | 说明 | 文档 |
| --- | --- | --- |
| 浏览器自动化 | Agent 操作桌面端的内置浏览器或你自己的 Chrome，以文本方式读取页面。 | [内置浏览器](https://penguin.ooo/docs/builtin-browser) |
| 电脑操作 | Agent 在本机的桌面应用里工作：读取窗口、点击、输入、截图。 | [电脑操作](https://penguin.ooo/docs/computer-use) |
| 应用中心 | 所有 Agent 应用都从同一个图标网格打开，可自行整理成文件夹。 | [应用中心](https://penguin.ooo/docs/web-app#应用中心) |
| 一句话一个应用 | Agent 按你的描述构建应用；每次修改立即重新加载，并保存为可还原的版本。 | [工作台](https://penguin.ooo/docs/agents#工作台) |
| 插件市场 | 安装和分享由 Skill、钩子包、MCP Server 与应用组成的插件。 | [技能与插件](https://penguin.ooo/docs/skills) |
| 自进化工作台 | Optimizer 与并行的 Evaluator 在 Benchmark 上改进 Agent，分数更高才保留新版本。 | [自进化工作台](https://penguin.ooo/docs/self-evolution-workbench) |
| RSI 算法 | 20+ 种自进化算法（如 OPRO、APE、ACE）在模型不变的前提下改进 Agent 的提示词、Skill、工具与钩子。 | [自我进化](https://penguin.ooo/docs/self-improvement) |
| 目标模式 | 给 Agent 一个目标，它一轮接一轮地工作，直到目标完成、受阻或预算用尽。 | [目标模式](https://penguin.ooo/docs/goal-mode) |
| 公司模式 | 一个 Project 的 Agent 组成公司，靠日历、工单看板和频道连续运转数周，你坐在董事会里。 | [公司模式](https://penguin.ooo/docs/company-mode) |
| 远程机器 | 连接其他机器后，它们的 Agent 与对话和本机的并列，并在那台机器上运行。 | [机器上的 Agent](https://penguin.ooo/docs/agents#机器上的-agent) |
| 记忆 | Agent 跨对话保留学到的内容，你可以查看、编辑、导出和导入。 | [记忆](https://penguin.ooo/docs/agents#记忆标签页) |
| 密钥保险柜 | API Key 等变量传给 Agent 的命令，模型只看得到变量名。 | [密钥保险柜](https://penguin.ooo/docs/agents#密钥保险柜标签页) |
| 工具与 MCP | 刻意精简的内置工具集、审批模式与 MCP Server。 | [工具与审批](https://penguin.ooo/docs/tools) |
| Agent 沙盒 | 按文件与网络策略约束 Agent 的命令、钩子、MCP Server 和文件工具。 | [沙盒](https://penguin.ooo/docs/settings#沙盒) |
| 定时任务 | 在设定的时间给 Agent 发送提示词，单次或按周期重复。 | [定时任务](https://penguin.ooo/docs/schedules) |
| 聊天应用机器人 | 把一个对话连接到飞书、Telegram、QQ 或微信上的机器人。 | [远程控制](https://penguin.ooo/docs/remote-control) |
| 模型 | 通过内置的服务商目录和自定义 OpenAI 协议端点接入 1000+ 个模型，每个对话自选。 | [模型与供应商](https://penguin.ooo/docs/models) |
| 成本中心 | 按 Agent、模型和时间范围统计 Token、费用与失败的请求。 | [成本中心](https://penguin.ooo/docs/usage) |
| Agent API | 外部程序通过 HTTP 与 Agent 对话，并以 AMSP 流读取运行过程。 | [Agent API](https://penguin.ooo/docs/agent-api) |
| SDK 与 CLI | 用 `@prismshadow/penguin-core` 嵌入引擎，或用 `penguin` 命令运行任务。 | [SDK](https://penguin.ooo/docs/quickstart-sdk)、[CLI](https://penguin.ooo/docs/cli) |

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

每一项设计决策都是 [`rfcs/`](rfcs/) 下的一份 RFC，索引见 [penguin.ooo/rfcs](https://penguin.ooo/rfcs/)。在用编码 Agent？本仓库的开发 Skill 在 [`.agents/skills/`](.agents/skills/) 下，Claude Code 通过 `.claude` 软链接直接加载。

开发命令、质量门禁、仓库布局和 changelog 规则见 [CONTRIBUTING.md](.github/CONTRIBUTING.md)。

## 贡献者

感谢所有为 PenguinHarness 贡献过的伙伴。

<p align="center">
  <a href="https://github.com/Prism-Shadow/penguin-harness/graphs/contributors"><img src="https://contrib.rocks/image?repo=Prism-Shadow/penguin-harness" alt="PenguinHarness 贡献者" /></a>
</p>

## 引用

如果你的研究使用了 PenguinHarness，请引用：

```bibtex
@software{penguinharness2026,
  author  = {{PrismShadow Team}},
  title   = {PenguinHarness: Efficient Self-Improving Harness for Everyone},
  year    = {2026},
  url     = {https://github.com/Prism-Shadow/penguin-harness},
  license = {Apache-2.0}
}
```

## 致谢

本仓库得益于以下项目：

- [MinGit](https://github.com/git-for-windows/git)：Windows 上捆绑的 POSIX shell 和 Git
- [GenericAgent](https://github.com/lsdefine/genericagent)：内置浏览器自动化

各项目的许可证见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

## 协议

[Apache-2.0](LICENSE) © 2026 Prism Shadow

## 维护团队

**组织**：PrismShadow AI、清和乐章

**维护成员**：

- Yaowei Zheng（LlamaFactory、PrismShadow）
- Yangxi Xiang
- Junhao Hu
- Leijun Zhou（PrismShadow）
- Zhihao Liu（PrismShadow）
- Xiang Qu（PrismShadow）
- Hengjin Dou（PrismShadow）
- Ning Wang（清和乐章）
- Ming Lu（清和乐章）

Built with ❤️

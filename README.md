<p align="center">
  <img src="packages/landing/public/penguin-logo.svg" alt="PenguinHarness logo" width="88" />
</p>

<h1 align="center">PenguinHarness</h1>

<p align="center"><strong>Self-Evolving Harness OS for RSI</strong><br />The unified self-evolving foundation for agent apps, dozens of times cheaper.</p>

<p align="center">
  <a href="https://penguin.ooo/download">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/readme/download-en-dark.svg" />
      <img src="assets/readme/download-en-light.svg" alt="Download App" height="44" />
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@prismshadow/penguin-core"><img src="https://img.shields.io/npm/v/@prismshadow/penguin-core" alt="npm version" /></a>
  <a href="https://github.com/Prism-Shadow/penguin-harness/actions/workflows/ci.yml"><img src="https://github.com/Prism-Shadow/penguin-harness/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/Prism-Shadow/penguin-harness/actions/workflows/pages.yml"><img src="https://github.com/Prism-Shadow/penguin-harness/actions/workflows/pages.yml/badge.svg" alt="Deploy Site" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0" /></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2024-brightgreen" alt="Node >= 24" />
</p>

<p align="center">
  <a href="https://penguin.ooo/"><img src="https://img.shields.io/badge/Website-penguin.ooo-1f6feb?logo=googlechrome&logoColor=white" alt="Website" /></a>
  <a href="https://penguin.ooo/docs/"><img src="https://img.shields.io/badge/Docs-penguin.ooo%2Fdocs-1f6feb?logo=readthedocs&logoColor=white" alt="Docs" /></a>
  <a href="https://penguin.ooo/blog"><img src="https://img.shields.io/badge/Blog-penguin.ooo%2Fblog-1f6feb?logo=rss&logoColor=white" alt="Blog" /></a>
</p>

<p align="center">
  <a href="https://discord.gg/eFHKqqcU3D"><img src="https://img.shields.io/badge/Discord-join%20chat-5865F2?logo=discord&logoColor=white" alt="Discord" /></a>
  <a href="https://x.com/code_hiyouga"><img src="https://img.shields.io/badge/X-code%5Fhiyouga-000000?logo=x&logoColor=white" alt="X (Twitter)" /></a>
  <a href="https://github.com/Prism-Shadow/penguin-harness-community/blob/main/assets/wechat/penguin.jpg"><img src="https://img.shields.io/badge/WeChat-user%20group-07C160?logo=wechat&logoColor=white" alt="WeChat" /></a>
  <a href="https://gitcode.com/Prism-Shadow/penguin-harness"><img src="https://gitcode.com/Prism-Shadow/penguin-harness/star/badge.svg" alt="GitCode stars" /></a>
</p>

<p align="center">
  <a href="https://www.producthunt.com/products/penguinharness?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-penguinharness" target="_blank" rel="noopener noreferrer"><img alt="PenguinHarness - Let Agents Autonomously Build Better Agents for $0.02 | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1202577&amp;theme=light&amp;t=1784804711946" /></a>
  <a href="https://watcha.cn/products/penguinharness" target="_blank" rel="noopener noreferrer"><img alt="PenguinHarness Watcha badge" width="250" src="https://watcha.cn/api/v2/products/penguinharness/badge?style=1&amp;dark=false" /></a>
</p>

<p align="center">English | <a href="README.zh.md">简体中文</a></p>

[![The PenguinHarness film: how to manage, tune and customise agent apps on one Harness OS (2:20)](assets/readme/promo-poster-en.jpg)](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/download/v10/penguinharness-promo-en-v10-720p.mp4)

The PenguinHarness film (2:20, 720p). [All cuts and subtitles](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/tag/v10) · [中文版](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/download/v10/penguinharness-promo-zh-v10-720p.mp4)

## Why PenguinHarness?

PenguinHarness is a Harness OS: your agent apps run on one base that shares model tokens and Agent Memory, and they improve themselves while the model stays fixed, in a desktop app, a Web App, a CLI and an SDK.

- 🧩 **Harness OS**: Manage **many agent apps** on one base that schedules model tokens and Agent Memory for all of them.

- 🔁 **Self-evolving**: **20+ RSI algorithms** out of the box tune an agent from one sentence for under US$2, on a harness **dozens of times cheaper** to run.

- ✨ **One sentence, one app**: Describe an **agent app** and it lands in your App Center, then **hot-reloads** as you ask for changes.

## Features

| Feature | What it does | Docs |
| --- | --- | --- |
| Browser automation | Agents drive the desktop app's built-in browser or your own Chrome, reading pages as text. | [Built-in Browser](https://penguin.ooo/docs/builtin-browser) |
| Computer use | Agents work in the computer's desktop apps: they read windows, click, type and take screenshots. | [Computer Use](https://penguin.ooo/docs/computer-use) |
| App Center | Every agent app opens from one grid of tiles, which you arrange into folders. | [The App Center](https://penguin.ooo/docs/web-app#the-app-center) |
| Apps from one sentence | An agent builds the app you describe; each change reloads it at once and is kept as a version you can restore. | [Workbenches](https://penguin.ooo/docs/agents#workbenches) |
| Plugin market | Install and share plugins of Skills, hook packages, MCP servers and apps. | [Skills & Plugins](https://penguin.ooo/docs/skills) |
| Self-Evolution Workbench | An Optimizer and parallel Evaluators improve an agent on Benchmarks and keep a version only when it scores higher. | [Self-Evolution Workbench](https://penguin.ooo/docs/self-evolution-workbench) |
| RSI algorithms | 20+ self-evolution algorithms, such as OPRO, APE and ACE, improve an agent's prompts, Skills, tools and hooks while the model stays fixed. | [Self-Improvement](https://penguin.ooo/docs/self-improvement) |
| Goal mode | Give an agent an objective, and it keeps working round after round until the goal is done, blocked or out of budget. | [Goal Mode](https://penguin.ooo/docs/goal-mode) |
| Company mode | A Project's agents run as a company for weeks, on a calendar, a ticket board and channels, with you on its board. | [Company Mode](https://penguin.ooo/docs/company-mode) |
| Remote machines | Connect other machines; their agents and conversations sit beside the local ones and run there. | [Agents on machines](https://penguin.ooo/docs/agents#agents-on-machines) |
| Memory | Agents keep what they learn across conversations; you can view, edit, export and import it. | [Memory](https://penguin.ooo/docs/agents#memory-tab) |
| Vault | API keys and other variables reach an agent's commands; the model sees only their names. | [Vault](https://penguin.ooo/docs/agents#vault-tab) |
| Tools and MCP | A deliberately small built-in toolset, approval modes and MCP servers. | [Tools & Approval](https://penguin.ooo/docs/tools) |
| Agent Sandbox | Confines an agent's commands, hooks, MCP servers and file tools to a file and network policy. | [Sandbox](https://penguin.ooo/docs/settings#sandbox) |
| Scheduled tasks | Send a prompt to an agent at a set time, once or on a repeating period. | [Scheduled tasks](https://penguin.ooo/docs/schedules) |
| Chat-app bots | Connect a conversation to a bot on Feishu, Telegram, QQ or WeChat. | [Remote control](https://penguin.ooo/docs/remote-control) |
| Models | 1000+ models from the built-in provider catalog and custom OpenAI-protocol endpoints, chosen per conversation. | [Models & Providers](https://penguin.ooo/docs/models) |
| Cost Center | Tokens, costs and failed requests by agent, model and time range. | [Cost Center](https://penguin.ooo/docs/usage) |
| Agent API | A program talks to an agent over HTTP and reads the run as an AMSP stream. | [Agent API](https://penguin.ooo/docs/agent-api) |
| SDK and CLI | Embed the engine with `@prismshadow/penguin-core`, or run tasks from the `penguin` command. | [SDK](https://penguin.ooo/docs/quickstart-sdk), [CLI](https://penguin.ooo/docs/cli) |

### Browser automation

Agents drive **the desktop app's built-in browser or your own Chrome** (through the [PenguinHarness Browser](https://chromewebstore.google.com/detail/penguinharness-browser/dodgfhpcbmkjfcbgnoidablfgjjhhmgp) extension), reading pages as text so each step costs **few tokens**. ([Tutorial](https://penguin.ooo/blog/let-agents-use-the-browser))

![An agent reads the PenguinHarness blog in the Browser panel](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-browser-en.png)

### App Center and plugin market

Every agent app lives in **one App Center**, and the **plugin market** installs and shares apps, Skills and hooks. ([Docs](https://penguin.ooo/docs/skills))

![The App Center: models, plugins, machines, the Self-Evolution Workbench and agent apps](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-20-app-center-en.png)

### Self-Evolution Workbench

An Optimizer and parallel Evaluators **improve an agent's prompts and Skills** on Benchmarks and keep a version **only when it scores higher**. ([Docs](https://penguin.ooo/docs/self-evolution-workbench))

![A Benchmark's score chart: three agents climbing across versions](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-benchmark-detail-en.png)

### Dozens of times cheaper

**Best accuracy** on complex data analysis at **1/70 of Claude Code's cost**, and a tie with OpenAI Codex on coding at **1/58 of its cost**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/benchmark-dark.svg" />
  <img src="assets/readme/benchmark-light.svg" alt="Benchmark: PenguinHarness leads the data-analysis suite and ties OpenAI Codex on coding, at a small fraction of both rivals' cost" />
</picture>

## Supported Models

These are the model families we focus on supporting. The app's **Models** page lists every variant and provider; custom OpenAI-protocol endpoints cover 1000+ more.

| Model | Providers |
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

## Installation

**Desktop app**: download it from [penguin.ooo/download](https://penguin.ooo/download) (macOS 11+, Windows 10+, Linux x64). It opens signed in and needs no terminal.

**Server and CLI**:

```bash
curl -fsSL https://penguin.ooo/install.sh | sh    # Linux / macOS
irm https://penguin.ooo/install.ps1 | iex         # Windows (PowerShell)
npm install -g @prismshadow/penguin-cli           # npm, Node >= 24
```

[Docker](https://penguin.ooo/docs/quickstart-docker) and [offline install](https://penguin.ooo/docs/quickstart-cli#offline-install) are in the docs.

## Quick Start

```bash
penguin web     # the Web App at http://127.0.0.1:7364, with a first-login link
penguin chat    # a conversation in the terminal
penguin run -m "Analyze data.csv and summarize quarterly sales"   # one task
```

Add a model on the **Models** page. The desktop app and the CLI share `~/.penguin/data`. To embed the engine, see the [SDK quick start](https://penguin.ooo/docs/quickstart-sdk).

## Development

```bash
pnpm install && pnpm build   # build first: core's exports point at dist/
pnpm dev                     # backend + web app together
```

Every design decision is an RFC in [`rfcs/`](rfcs/), indexed at [penguin.ooo/rfcs](https://penguin.ooo/rfcs/). Using a coding agent? The development Skills for this repository are in [`.agents/skills/`](.agents/skills/); Claude Code loads them through the `.claude` symlink.

See [CONTRIBUTING.md](.github/CONTRIBUTING.md) for the dev commands, quality gates, repo layout and changelog rule.

## Contributors

Thanks to everyone who has contributed to PenguinHarness!

<p align="center">
  <a href="https://github.com/Prism-Shadow/penguin-harness/graphs/contributors"><img src="https://contrib.rocks/image?repo=Prism-Shadow/penguin-harness" alt="PenguinHarness contributors" /></a>
</p>

## Citation

If you use PenguinHarness in your research, please cite:

```bibtex
@software{penguinharness2026,
  author  = {{PrismShadow Team}},
  title   = {PenguinHarness: Efficient Self-Improving Harness for Everyone},
  year    = {2026},
  url     = {https://github.com/Prism-Shadow/penguin-harness},
  license = {Apache-2.0}
}
```

## Acknowledgements

This repo benefits from:

- [MinGit](https://github.com/git-for-windows/git): the POSIX shell and Git bundled on Windows
- [GenericAgent](https://github.com/lsdefine/genericagent): built-in browser automation

See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for their licenses.

## License

[Apache-2.0](LICENSE) © 2026 Prism Shadow

## Maintenance team

**Organizations:** PrismShadow AI, Qinghe Dynamic

**Maintainers:**

- Yaowei Zheng (LlamaFactory, PrismShadow)
- Yangxi Xiang
- Junhao Hu
- Leijun Zhou (PrismShadow)
- Zhihao Liu (PrismShadow)
- Xiang Qu (PrismShadow)
- Hengjin Dou (PrismShadow)
- Ning Wang (Qinghe Dynamic)
- Ming Lu (Qinghe Dynamic)

Built with ❤️

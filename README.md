<p align="center">
  <img src="packages/landing/public/penguin-logo.svg" alt="PenguinHarness logo" width="88" />
</p>

<h1 align="center">PenguinHarness</h1>

<p align="center"><strong>From Vibe-Coding to Vibe-Finetuning</strong><br />The unified self-evolving foundation for agent apps, dozens of times cheaper.<br /><strong>1000+ models&nbsp;· 20+ RSI algorithms&nbsp;· 20+ Benchmarks</strong></p>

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

<p align="center">
  <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-20-app-center-en.png" alt="The App Center: models, plugins, machines, the Self-Evolution Workbench and agent apps in one Harness OS" width="900" />
</p>

PenguinHarness is an open-source, self-evolving Harness OS for recursive self-improvement (RSI): agent apps run on one base, share its model tokens and Agent Memory, and improve themselves. The model stays fixed; the harness evolves: prompts, Skills, tools and hooks. It runs on your computer or server as a desktop app, a Web App, a CLI and an SDK.

## One Harness OS. Shared tokens, shared memory.

**Too many agent apps to keep track of?** A classic OS schedules CPU and memory. A Harness OS schedules model tokens and Agent Memory. Coding and operations agents run in one framework, sharing context and each other's experience, with no fights over resources and every app within budget.

## Let your agents improve themselves

**Agent not good enough yet?** Dozens of RSI algorithms come built in. Start one with a sentence, for under US$2. In the spirit of LlamaFactory, every app plugs into one base and evolves with the rest: one RSI interface, N apps × N algorithms.

## Describe an agent app in a sentence, with hot reload

**Want an agent app of your own?** Say what you need and the app lands in your App Center. Ask for a change and it hot-reloads, no restart. Share the ones you like on the app market.

```text
Build a legal review agent with a simple workspace where users upload contracts, track the review, and download a report with risky clauses, explanations, and suggested revisions.
```

The result: a legal review app. Users upload contracts, follow each file's review, and download a report of risky clauses with explanations and suggested revisions. Five sample reviews cost $0.0423 in model calls.

https://github.com/user-attachments/assets/28c0ef95-1dfa-47be-bad0-7326ccdf4e7c

## A built-in multi-agent self-evolution workbench

An Optimizer dispatches parallel Evaluators to score every case, then rewrites the target agent's prompts and Skills, keeping only what scores higher. Every version is snapshotted before it changes, and every score lands in the Self-Evolution Workbench.

The RSI toolkits that ship from this repository:

| Toolkit | Algorithm |
| --- | --- |
| `default-rsi-toolkit` | Trial, reflect, improve: one hypothesis and one change per round |
| `opro-rsi-toolkit` | [OPRO](https://arxiv.org/abs/2309.03409): new instructions from the history of scored ones |
| `ape-rsi-toolkit` | [APE](https://arxiv.org/abs/2211.01910): candidate instructions induced from examples |
| `ace-rsi-toolkit` | [ACE](https://arxiv.org/abs/2510.04618): lessons from Traces curated into a playbook |
| `awm-rsi-toolkit` | [AWM](https://arxiv.org/abs/2409.07429): workflows induced from successful runs |
| `skilladam-rsi-toolkit` | [SkillAdam](https://arxiv.org/abs/2609.08944): evolving issue tracker and adaptive Skill edit budget |
| `skillopt-rsi-toolkit` | [SkillOpt](https://arxiv.org/abs/2605.23904): bounded Skill edits, score-based selection and cross-epoch reflection |
| `openskill-rsi-toolkit` | [OpenSkill](https://arxiv.org/abs/2606.06741): external research and independent virtual tests before frozen-State evaluation |
| `trace-rsi-toolkit` | [TRACE](https://arxiv.org/abs/2608.22793): skill-bank evolution from contrasting trajectories, with consistency measurement |
| `rrsi-rsi-toolkit` | [RRSI](https://arxiv.org/abs/2609.24972): annealed edit budget, a leakage Critic before any measurement, a Pruner for what stopped earning, and a noise-floored selection rule |

The Self-Evolution Workbench of every new Project's default agent includes seventeen Benchmarks, run as Harbor tasks in Docker: PenguinHarness Benchmark Sec A to Sec E (from rag-bench-essential, DeepSWE, AutomationBench, Terminal-Bench-Science and Terminal-Bench) and a Train/Test pair for each of GDPEVO Essential's six scenarios. More are in [penguin-harness-benchmark](https://github.com/Prism-Shadow/penguin-harness-benchmark).

<p align="center">
  <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-benchmark-detail-en.png" alt="A Benchmark's score chart: three agents climbing across versions" width="820" />
</p>

**Demo:** a decision agent is evaluated, revises its working method once, and is retested on the same model. Its score goes from 84 to 100, and the cost of every run is on screen.

https://github.com/user-attachments/assets/7925b4b5-db78-4e00-b209-89deca394e34

## An extremely lightweight agent architecture

An agent is a set of files. Self-evolution changes the files, never the model.

| Concept | Principle | What it means |
| --- | --- | --- |
| AMSP | Simplest is the best | The engine streams AMSP records, the Trace stores them, the Web App renders them, the Agent API serves them. No second format. ([AMSP records](https://penguin.ooo/docs/amsp-records)) |
| Penguin SDK | Harness for building agents | Tasks run on `@prismshadow/penguin-core`, also on npm. With the `penguin-sdk` Skill an agent builds a standalone app, such as a RAG app. ([SDK quick start](https://penguin.ooo/docs/quickstart-sdk)) |
| Agent State | Harness for recursive self-improvement | Its prompt, Skills and settings are files in its Agent State. Self-evolution edits them and snapshots each version first. ([Configuration reference](https://penguin.ooo/docs/configuration)) |

## Every agent component, integrated

An agent library gives you only the loop that calls the model and its tools; you build the interface, run records, scoring and API yourself. PenguinHarness integrates the rest: the Web App, Traces, the Self-Evolution Workbench with built-in Benchmarks, self-evolution toolkits, the Agent API and a sandbox.

<table>
  <tr>
    <td width="50%" valign="top">
      <b>Browser automation</b><br />
      Agents drive your own Chrome through the PenguinHarness Browser extension, or the desktop app's built-in browser. They read pages as text and act through short scripts, so a step costs few tokens. <a href="https://penguin.ooo/blog/let-agents-use-the-browser">Tutorial</a><br /><br />
      <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-browser-en.png" alt="An agent reads the PenguinHarness blog in the Browser panel" />
    </td>
    <td width="50%" valign="top">
      <b>Workbenches</b><br />
      Every agent can have its own hot-reloaded workbench: ask for one and the agent writes the page and its server code. The workbench appears as a tab beside the agent's chat. <a href="https://penguin.ooo/blog/build-agent-apps-with-workflows">Tutorial</a><br /><br />
      <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-workflow-en.png" alt="A legal agent's Contract desk page" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>Remote machines</b><br />
      Add a machine the server reaches over ssh. Conversations in a Workspace on that machine run on it, in the same window. <a href="https://penguin.ooo/blog/run-agents-on-remote-machines">Tutorial</a><br /><br />
      <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-machines-en.png" alt="A conversation running on the machine devbox" />
    </td>
    <td width="50%" valign="top">
      <b>Agent API</b><br />
      One unified API connects any agent to any external app: send input over HTTP and read the run back as a stream of AMSP events. <a href="https://penguin.ooo/blog/call-agents-with-the-agent-api">Tutorial</a><br /><br />
      <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-agent-api-en.png" alt="An agent's Try it panel after one run" />
    </td>
  </tr>
</table>

Replies can also carry UI: choices, forms, steps, Mermaid diagrams and live widgets ([A2UI](https://penguin.ooo/blog/penguinharness-0-2-15)).

### Built-in plugins

Agents can also write and optimize their own Skills ([docs](https://penguin.ooo/docs/skills)).

| Category             | Plugins                                                                       |
| -------------------- | ----------------------------------------------------------------------------- |
| Agent Self-Evolution | `rsi-workbench`, `default-rsi-toolkit`, `opro-rsi-toolkit`, `ape-rsi-toolkit`, `ace-rsi-toolkit`, `awm-rsi-toolkit`, `skilladam-rsi-toolkit`, `skillopt-rsi-toolkit`, `openskill-rsi-toolkit`, `trace-rsi-toolkit`, `rrsi-rsi-toolkit` |
| Office Productivity  | `a2ui`, `data-analysis`, `use-firecrawl`, `browser-automation`, `use-bento-slides`, `goal`, `trace-lookup`, `agent-company`, `penguin-support` |
| Software Development | `software-development` |
| AI App Development   | `agent-development`, `model-development`, `skill-porting` |

A2UI, External Plugin Porting and Firecrawl ship with the product from [PenguinHarness Apps](https://github.com/Prism-Shadow/penguin-harness-apps). Its other workbenches and Skills can be installed through the plugin marketplace.

## Dozens of times cheaper

Accuracy on par with Claude Code and OpenAI Codex. Each product runs on the model it is usually paired with; we compare accuracy, Tokens used and cost.

- **Complex data analysis:** best accuracy, 66.67% against 53.33% for both rivals, at 1/35 of OpenAI Codex's cost and 1/70 of Claude Code's.
- **Coding tasks:** ties OpenAI Codex on accuracy (71.25%), trails Claude Code (86.25%), at 1/58 and 1/39 of their cost.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/benchmark-dark.svg" />
    <img src="assets/readme/benchmark-light.svg" alt="Benchmark: PenguinHarness leads the data-analysis suite and ties OpenAI Codex on coding, at a small fraction of both rivals' cost" width="920" />
  </picture>
</p>

## Already in production at real companies

Agents two companies built with PenguinHarness now run in production.

- **Screening-report QC.** A health-screening group's report-QC agent runs on a local Qwen3 14B, so data never leaves the facility. A review round that took 30 minutes by hand now clears 30 reports a minute.
- **Production-line inspection.** A manufacturer's inspection agent runs across multiple live lines, watching equipment around the clock. It tries automated recovery first when something goes wrong. Downtime fell 65% and output roughly doubled.

## Supported models

These are the model families we focus on supporting. The app's **Models** page lists each variant and its providers.

### Closed-source models

| Model | Providers |
| --- | --- |
| GPT 6.1 | OpenAI, OpenRouter |
| Claude 5.5 | Anthropic, OpenRouter, OpenCode Go |
| Gemini 4 | Google Gemini, OpenRouter, Penguin Go, OpenCode Go |
| Grok 4.7 | OpenRouter, OpenCode Go |
| Qwen 4 Max | TokenDance, JellyToken, OpenCode Go |

### Open-source models

| Model | Providers |
| --- | --- |
| DeepSeek V4.1 | DeepSeek, OpenRouter, Fireworks AI, SiliconFlow, Atlas Cloud, Runcrate, JellyToken, TokenDance, Penguin Go, OpenCode Go, Qwen Token Plan, Qwen Pay-As-You-Go, ModelScope |
| Kimi K3.1 | Moonshot AI, OpenRouter, TokenDance, OpenCode Go |
| GLM 5.4 | Z.AI, OpenRouter, TokenDance, Qwen Pay-As-You-Go |
| MiniMax M4 | MiniMax, OpenRouter, TokenDance, Qwen Pay-As-You-Go |
| Hy4 | OpenRouter, TokenDance, OpenCode Go, SiliconFlow |

OpenCode Go offers Claude Haiku 5.5; Opus 5.5 and Sonnet 5.5 are available through Anthropic and OpenRouter. Kimi K3.1 is the Pro model. SiliconFlow serves Hy4 preview.

Custom OpenAI-protocol endpoints also work, covering 1000+ online and local models.

## Install the desktop app in one step

The desktop app ships its own local server and full interface, ready once installed. On a server, one command installs it for the Web UI or terminal.

### Desktop app

Download the installer from [penguin.ooo/download](https://penguin.ooo/download): macOS 11+ (dmg), Windows 10+ (exe) or Linux x64 (AppImage, deb). The app opens signed in and needs no terminal.

### CLI and server

| Platform | Install command |
| --- | --- |
| Linux / macOS | `curl -fsSL https://penguin.ooo/install.sh \| sh` |
| Windows (PowerShell) | `irm https://penguin.ooo/install.ps1 \| iex` |
| npm (Node >= 24) | `npm install -g @prismshadow/penguin-cli` |

Then run `penguin web`. It serves the Web App at `http://127.0.0.1:7364` and prints a first-login link until a password is set; models are configured on the **Models** page. The desktop app and the CLI share `~/.penguin/data`.

### Docker

```bash
docker run -d --name penguin -p 127.0.0.1:7364:7364 -v penguin-data:/data hiyouga/penguinharness:0.2.21
docker logs penguin       # the first-login link, openable as it stands on this machine
```

The image serves on port 7364 with its data on the `/data` volume, for `linux/amd64` and `linux/arm64`; `latest` follows changes to the image's runtime or build inputs on `main`, and each release is also tagged with its version. The example listens on loopback only. For a network-facing deployment, Compose and upgrades, see the [Docker quickstart](https://penguin.ooo/docs/quickstart-docker).

<details>
<summary><b>Offline install (air-gapped machines)</b></summary>

Every <a href="https://github.com/Prism-Shadow/penguin-harness/releases">GitHub Release</a> attaches exactly one package per target — Linux and macOS in x64 / arm64, Windows in x64, plus a runtime-less universal package. The same file serves online and offline installation. Each package seals the program payload, its SHA256 checksum and the platform's installer. Download the one file on a networked machine, copy it to the target, extract once and run the bundled installer — no network, no separate checksum file to carry (the sealed SHA256 is always verified).

**Linux (on arm64, use `penguin-linux-arm64.tar.gz`):**

```bash
mkdir penguin-install
tar -xzf penguin-linux-x64.tar.gz -C penguin-install
./penguin-install/install.sh
```

**macOS (Apple silicon shown; on Intel, use `penguin-darwin-x64.tar.gz`):**

```bash
mkdir penguin-install
tar -xzf penguin-darwin-arm64.tar.gz -C penguin-install
./penguin-install/install.sh
```

**Windows (unzip, then double-click `install.cmd` — or run it in PowerShell):**

```powershell
Expand-Archive penguin-win32-x64.zip -DestinationPath penguin-install
cd penguin-install
.\install.cmd
```

</details>

### Chrome extension (optional)

[PenguinHarness Browser](https://chromewebstore.google.com/detail/penguinharness-browser/dodgfhpcbmkjfcbgnoidablfgjjhhmgp) lets agents drive the tabs you hand them in your own Chrome.

## CLI and SDK

The same engine, scriptable, and made to be driven by agents:

```bash
penguin config model add --provider deepseek --model-id deepseek-flash --api-key sk-... --set-default
penguin run -m "Create hello.txt containing Hello, Penguin"   # one-shot task
penguin chat       # interactive REPL (/compact, /clear, /exit, Ctrl-C to interrupt)
penguin server     # headless service (same API the Web App uses)
```

```ts
import { createAgent, isCompleteModelMessage, userText } from "@prismshadow/penguin-core";

const agent = await createAgent({ agentId: "default_agent" });
const session = await agent.createSession({ workspaceDir: process.cwd() });

for await (const output of session.run([userText("Create hello.txt containing hi")], {
  approve: async () => "allow", // per-tool-call approval
})) {
  if (isCompleteModelMessage(output) && output.payload.type === "text") {
    console.log(output.payload.text);
  }
}
```

## Roadmap

- [x] Public release of the benchmark suite
- [x] Desktop app
- [x] Windows support
- [x] Agent company and templates
- [ ] Company-level self-evolution
- [ ] OpenShell integration (permission-governed shell)
- More to come…

## Development

```bash
pnpm install && pnpm build   # build first: core's exports point at dist/
pnpm dev                     # backend + web app together (prefixed logs, deps built once)
```

Working on this repository with a coding agent: its development Skills are in `.agents/skills/` (`penguin-harness-dev`, `penguin-harness-frontend`, `penguin-harness-manual-test`, `penguin-harness-writing`). Claude Code loads them with no install, through the `.claude` → `.agents` symlink; for another agent, link or copy `.agents/skills/*` into the directory it reads Skills from.

See [CONTRIBUTING.md](.github/CONTRIBUTING.md) for the full workspace guide: dev commands, quality gates, repo layout, and the changelog rule.

## Join the community and explore the future of self-evolution

Ask a question, or open an Issue or a PR.

- [Discord](https://discord.gg/eFHKqqcU3D): talk with the team and other developers.
- [X (Twitter)](https://x.com/code_hiyouga): product updates and releases.
- [WeChat group](https://github.com/Prism-Shadow/penguin-harness-community/blob/main/assets/wechat/penguin.jpg): the Chinese-language group.
- [GitHub](https://github.com/Prism-Shadow/penguin-harness): source code, Issues and PRs.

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

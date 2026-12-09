<p align="center">
  <img src="packages/landing/public/penguin-logo.svg" alt="PenguinHarness 标志" width="88" />
</p>

<h1 align="center">PenguinHarness</h1>

<p align="center"><strong>从许愿式编程到许愿式调优</strong><br />Agent 应用的统一自进化底座，成本降低几十倍<br /><strong>1000+ 模型&nbsp;· 20+ 自进化算法&nbsp;· 20+ 评估集</strong></p>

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

<p align="center">
  <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-20-app-center-zh.png" alt="应用中心：模型库、插件、机器、自进化工作台与各个 Agent 应用都在同一个 Harness OS 里" width="900" />
</p>

PenguinHarness 是开源的自进化 Harness OS，为 Agent 自进化（recursive self-improvement, RSI）而生：Agent 应用跑在同一个底座上，共享模型 Token 与 Agent Memory，并持续自我进化。模型保持不变，进化的是 Harness：提示词、Skill、工具和钩子。它可以在你的电脑或服务器上运行，提供桌面端、Web App、CLI 和 SDK。

## 一个 Harness OS，共享 Token 与记忆

**Agent 应用越装越多，管不过来？** 传统 OS 调度 CPU 和内存，Harness OS 调度模型 Token 和 Agent Memory。编码 Agent 和运营 Agent 跑在同一套框架里，共享上下文，复用彼此的经验，不抢资源，也不爆额度。

## 让 Agent 自我进化，越用越好

**Agent 效果不够好？** 内置数十种开箱即用的 RSI 算法，一句话启动，不到 2 美元。延续 LlamaFactory 的思路，所有应用接入同一个底座，一起进化：统一 RSI 接口，N 个应用 × N 种算法。

## 一句话生成 Agent 应用，支持热更新

**想要一个自己的 Agent 应用？** 描述需求，应用直接装进应用中心；想改哪里接着说，热更新无需重启。做好的应用还能分享到应用市场。

```text
新建一个法务智能体，负责审阅合同、协议等法律文件：找出风险条款、说明理由并给出修改建议。再在法务智能体上做一个 Agent Workbench 标签页，当作它的工作台：我上传文件后，由它在后台分析，完成后生成一份分析报告供我下载。页面上只要上传、文件列表（每个文件的处理状态）和报告下载，不显示任何对话过程；颜色一律取自主题变量，明暗两种主题下都要好看。
```

结果：一个法务审阅应用。上传合同后，可以查看每个文件的处理状态，并下载列出风险条款、理由和修改建议的审阅报告。5 次样件审阅的模型花费是 $0.0423。

https://github.com/user-attachments/assets/138744cd-9ab8-42f3-bf6d-b0a25f404132

## 内置多 Agent 自进化工作台

Optimizer 并行派发多个 Evaluator 逐题打分，再改写被测 Agent 的提示词与 Skill，分数更高才保留。每个版本改动前先存快照，每个分数都会进入自进化工作台。

本仓库提供的 RSI 工具包：

| 工具包 | 算法 |
| --- | --- |
| `default-rsi-toolkit` | 试跑、反思、提升：每轮一个假设、一处改动 |
| `opro-rsi-toolkit` | [OPRO](https://arxiv.org/abs/2309.03409)：从已评分指令的历史中生成新指令 |
| `ape-rsi-toolkit` | [APE](https://arxiv.org/abs/2211.01910)：从示例中归纳候选指令 |
| `ace-rsi-toolkit` | [ACE](https://arxiv.org/abs/2510.04618)：把 Trace 中的经验提炼成 playbook |
| `awm-rsi-toolkit` | [AWM](https://arxiv.org/abs/2409.07429)：从成功的运行中归纳出工作流 |
| `skilladam-rsi-toolkit` | [SkillAdam](https://arxiv.org/abs/2609.08944)：持续更新问题记录，按评分变化调整 Skill 编辑预算 |
| `skillopt-rsi-toolkit` | [SkillOpt](https://arxiv.org/abs/2605.23904)：限制文本编辑幅度，按评分筛选候选，并在训练轮次之间总结经验 |
| `openskill-rsi-toolkit` | [OpenSkill](https://arxiv.org/abs/2606.06741)：先通过外部检索与独立虚拟验证构建技能，再评测冻结的 State |
| `trace-rsi-toolkit` | [TRACE](https://arxiv.org/abs/2608.22793)：对比成功与失败轨迹，进化技能库并测量一致性 |
| `rrsi-rsi-toolkit` | [RRSI](https://arxiv.org/abs/2609.24972)：退火收紧修改预算，测量前先由 Critic 过滤基准过拟合，Pruner 报告不再挣得位置的组件，选择只看噪声下限与 token 成本 |

每个新建 Project 的默认 Agent 的自进化工作台都自带十七个 Benchmark，以 Harbor 任务的形式跑在 Docker 里：PenguinHarness Benchmark Sec A 到 Sec E（来自 rag-bench-essential、DeepSWE、AutomationBench、Terminal-Bench-Science 和 Terminal-Bench），以及 GDPEVO Essential 六个场景各自的 Train/Test 对（共十二个 GDPEVO Essential 条目）。更多 Benchmark 见 [penguin-harness-benchmark](https://github.com/Prism-Shadow/penguin-harness-benchmark)。

<p align="center">
  <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-benchmark-detail-zh.png" alt="一个 Benchmark 的分数图：三个 Agent 随版本一路攀升" width="820" />
</p>

**演示**：以决策智能体为例，经过评测、一次工作方法的改进和同模型复测，分数从 84 提升到 100，每次运行的成本都看得到。

https://github.com/user-attachments/assets/8ab00e36-9da6-4706-aede-5cf63c3080fc

## 极其轻量的 Agent 架构设计

一个 Agent 就是一组文件，自进化只改文件，不动模型。

| 概念 | 原则 | 含义 |
| --- | --- | --- |
| AMSP | Simplest Is the Best | 引擎流式推送 AMSP 记录，Trace 负责存储，Web App 负责渲染，Agent API 对外提供服务。只有一种格式。（[AMSP 记录](https://penguin.ooo/docs/amsp-records)） |
| Penguin SDK | Harness for Building Agents | Task 运行在 `@prismshadow/penguin-core` 上，npm 上也能直接安装。有了 `penguin-sdk` Skill，Agent 就能构建独立应用，例如 RAG 应用。（[SDK 快速上手](https://penguin.ooo/docs/quickstart-sdk)） |
| Agent State | Harness for Recursive Self-Improvement | 提示词、Skill 和设置都是 Agent State 里的文件。自进化会修改这些文件，每个版本都先保存快照。（[配置参考](https://penguin.ooo/docs/configuration)） |

## Agent 各个组件快速集成

Agent 开发库只提供调用模型和工具的循环，界面、运行记录、评分和 API 都要自己搭建。其余组件 PenguinHarness 已经集成好：Web App、Trace、内置 Benchmark 的自进化工作台、自进化工具包、Agent API 和沙箱。

<table>
  <tr>
    <td width="50%" valign="top">
      <b>浏览器自动化</b><br />
      Agent 通过 PenguinHarness Browser 扩展操作你自己的 Chrome，也可以用桌面端的内置浏览器。读页面用文本、操作用短脚本，每一步只花很少的 Token。<a href="https://penguin.ooo/blog/let-agents-use-the-browser">教程</a><br /><br />
      <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-browser-zh.png" alt="Agent 在浏览器面板里阅读 PenguinHarness 博客" />
    </td>
    <td width="50%" valign="top">
      <b>工作台</b><br />
      每个 Agent 都能有自己的热定制工作台：开口要一个，Agent 就把页面和服务端代码一起写好，作为标签页显示在对话旁边。<a href="https://penguin.ooo/blog/build-agent-apps-with-workflows">教程</a><br /><br />
      <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-workflow-zh.png" alt="法务 Agent 的合同工作台页面" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>远程机器</b><br />
      添加一台机器，服务器通过 ssh 连接它。那台机器上 Workspace 里的会话就在那台机器上运行，而且仍在同一个窗口里。<a href="https://penguin.ooo/blog/run-agents-on-remote-machines">教程</a><br /><br />
      <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-machines-zh.png" alt="在 devbox 机器上运行的一个会话" />
    </td>
    <td width="50%" valign="top">
      <b>Agent API</b><br />
      通过统一 API 把任意 Agent 接入外部应用：经 HTTP 发送输入，再以 AMSP 事件流读回运行过程。<a href="https://penguin.ooo/blog/call-agents-with-the-agent-api">教程</a><br /><br />
      <img src="https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-14-agent-api-zh.png" alt="运行一次后的「试一试」面板" />
    </td>
  </tr>
</table>

回复还可以自带 UI：选项、表单、步骤、Mermaid 图表和实时小组件（[A2UI](https://penguin.ooo/blog/penguinharness-0-2-15)）。

### 内置插件库

Agent 还能编写并优化自己的 Skill（[文档](https://penguin.ooo/docs/skills)）。

| 分类 | 插件                                                                       |
| -------------------- | ----------------------------------------------------------------------------- |
| Agent 自进化 | `rsi-workbench`, `default-rsi-toolkit`, `opro-rsi-toolkit`, `ape-rsi-toolkit`, `ace-rsi-toolkit`, `awm-rsi-toolkit`, `skilladam-rsi-toolkit`, `skillopt-rsi-toolkit`, `openskill-rsi-toolkit`, `trace-rsi-toolkit`, `rrsi-rsi-toolkit` |
| 办公效率 | `a2ui`, `data-analysis`, `use-firecrawl`, `browser-automation`, `use-bento-slides`, `goal`, `trace-lookup`, `agent-company`, `penguin-support` |
| 软件开发 | `software-development` |
| AI 应用开发 | `agent-development`, `model-development`, `skill-porting` |

A2UI、外部插件移植和 Firecrawl 从 [PenguinHarness Apps](https://github.com/Prism-Shadow/penguin-harness-apps) 随产品分发。其他来自该仓库的工作台和技能可在插件市场按需安装。

## 成本只要几十分之一

准确率比肩 Claude Code 与 OpenAI Codex。每个产品都跑在自己常用的模型上，我们对比准确率、Token 用量和成本。

- **复杂数据分析**：PenguinHarness 准确率三者最高，达 66.67%，两款竞品均为 53.33%，成本是 OpenAI Codex 的 1/35、Claude Code 的 1/70。
- **代码任务**：准确率与 OpenAI Codex 持平（71.25%），低于 Claude Code（86.25%），成本分别是 OpenAI Codex 的 1/58、Claude Code 的 1/39。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/benchmark-dark.svg" />
    <img src="assets/readme/benchmark-light.svg" alt="Benchmark：PenguinHarness 在数据分析套件上领先，在编程上与 OpenAI Codex 打平，成本只有两家竞品的一小部分" width="920" />
  </picture>
</p>

## 在真实企业场景已经落地

两家企业用 PenguinHarness 构建的 Agent 已在生产环境中运行。

- **体检报告质控**：一家体检机构的报告质控 Agent 跑在本地 Qwen3 14B 上，数据不出机房。人工审核一轮要 30 分钟，现在每分钟能过 30 份报告。
- **产线设备巡检**：一家制造商的产线巡检 Agent 同时跑在多条产线上，全天候盯着设备。出了问题先尝试自动恢复。停机时间下降 65%，产出提升约 2 倍。

## 支持的模型

重点支持以下模型系列。各型号的具体版本和供应商见应用的**模型库**。

### 闭源模型

| 模型 | 服务商 |
| --- | --- |
| GPT 6.1 | OpenAI, OpenRouter |
| Claude 5.5 | Anthropic, OpenRouter, OpenCode Go |
| Gemini 4 | Google Gemini, OpenRouter, Penguin Go, OpenCode Go |
| Grok 4.7 | OpenRouter, OpenCode Go |
| Qwen 4 Max | TokenDance, JellyToken, OpenCode Go |

### 开源模型

| 模型 | 服务商 |
| --- | --- |
| DeepSeek V4.1 | DeepSeek, OpenRouter, Fireworks AI, SiliconFlow, Atlas Cloud, Runcrate, JellyToken, TokenDance, Penguin Go, OpenCode Go, Qwen Token Plan, Qwen Pay-As-You-Go, ModelScope |
| Kimi K3.1 | Moonshot AI, OpenRouter, TokenDance, OpenCode Go |
| GLM 5.4 | Z.AI, OpenRouter, TokenDance, Qwen Pay-As-You-Go |
| MiniMax M4 | MiniMax, OpenRouter, TokenDance, Qwen Pay-As-You-Go |
| Hy4 | OpenRouter, TokenDance, OpenCode Go, SiliconFlow |

Claude 5.5 的 OpenCode Go 预设为 Haiku；Opus 5.5 和 Sonnet 5.5 可通过 Anthropic、OpenRouter 使用。Kimi K3.1 为 Pro 型号。SiliconFlow 提供的是 Hy4 preview。

此外支持自定义 OpenAI 协议端点，可接入 1000+ 个在线和本地模型。

## 一键安装桌面版客户端

桌面版内置本地服务与完整界面，装好即用；服务器上也可以一行命令安装，再用 Web 界面或终端。

### 桌面端

从 [penguin.ooo/download](https://penguin.ooo/download) 下载安装包：macOS 11+（dmg）、Windows 10+（exe）或 Linux x64（AppImage、deb）。应用打开即已登录，无需终端。

### CLI 与服务器

| 平台 | 安装命令 |
| --- | --- |
| Linux / macOS | `curl -fsSL https://penguin.ooo/install.sh \| sh` |
| Windows（PowerShell） | `irm https://penguin.ooo/install.ps1 \| iex` |
| npm（Node >= 24） | `npm install -g @prismshadow/penguin-cli` |

然后运行 `penguin web`：它在 `http://127.0.0.1:7364` 上提供 Web App，在设置密码之前会打印首次登录链接；模型在**模型库**页面配置。桌面端和 CLI 共用 `~/.penguin/data`。

### Docker

```bash
docker run -d --name penguin -p 127.0.0.1:7364:7364 -v penguin-data:/data hiyouga/penguinharness:0.2.21
docker logs penguin       # 首次登录链接，在本机可原样打开
```

镜像在 7364 端口提供服务，数据存放在 `/data` 卷，适用于 `linux/amd64` 和 `linux/arm64`；`latest` 跟随 `main` 中影响镜像运行代码或构建输入的改动，每次发布也会打上对应版本号的标签。上面的示例只监听回环地址。如需面向网络的部署、Compose 和升级，参见 [Docker 快速上手](https://penguin.ooo/docs/quickstart-docker)。

<details>
<summary><b>离线安装（物理隔离的机器）</b></summary>

每个 <a href="https://github.com/Prism-Shadow/penguin-harness/releases">GitHub Release</a> 为每个目标平台恰好附带一个包：Linux 和 macOS 提供 x64 / arm64 版本，Windows 提供 x64 版本，另有一个不含运行时的通用包。在线安装和离线安装用的是同一个文件。每个包都封入程序本体、对应的 SHA256 校验值和所在平台的安装器。在联网机器上下载这一个文件，拷贝到目标机器，解压一次，运行自带的安装器即可，无需网络，也无需单独携带校验文件（封入的 SHA256 始终会被校验）。

**Linux**（**arm64 机器请使用 `penguin-linux-arm64.tar.gz`**）：

```bash
mkdir penguin-install
tar -xzf penguin-linux-x64.tar.gz -C penguin-install
./penguin-install/install.sh
```

**macOS**（**以 Apple silicon 为例**；**Intel 机器请使用 `penguin-darwin-x64.tar.gz`**）：

```bash
mkdir penguin-install
tar -xzf penguin-darwin-arm64.tar.gz -C penguin-install
./penguin-install/install.sh
```

**Windows**（**解压后双击 `install.cmd`**，**或在 PowerShell 中运行**）：

```powershell
Expand-Archive penguin-win32-x64.zip -DestinationPath penguin-install
cd penguin-install
.\install.cmd
```

</details>

### Chrome 扩展（可选）

[PenguinHarness Browser](https://chromewebstore.google.com/detail/penguinharness-browser/dodgfhpcbmkjfcbgnoidablfgjjhhmgp) 让 Agent 在你自己的 Chrome 里操控你交给它们的标签页。

## CLI 与 SDK

同一套引擎，支持脚本调用，专为 Agent 驱动而设计：

```bash
penguin config model add --provider deepseek --model-id deepseek-flash --api-key sk-... --set-default
penguin run -m "Create hello.txt containing Hello, Penguin"   # 单次任务
penguin chat       # 交互式 REPL（/compact、/clear、/exit、Ctrl-C 中断）
penguin server     # 无界面服务（与 Web 应用同一套 API）
```

```ts
import { createAgent, isCompleteModelMessage, userText } from "@prismshadow/penguin-core";

const agent = await createAgent({ agentId: "default_agent" });
const session = await agent.createSession({ workspaceDir: process.cwd() });

for await (const output of session.run([userText("Create hello.txt containing hi")], {
  approve: async () => "allow", // 按工具调用逐个审批
})) {
  if (isCompleteModelMessage(output) && output.payload.type === "text") {
    console.log(output.payload.text);
  }
}
```

## 路线图

- [x] Benchmark 套件公开发布
- [x] 桌面端
- [x] 支持 Windows
- [x] Agent 公司与模板
- [ ] 公司级自进化
- [ ] 集成 OpenShell（权限管控的 shell）
- 还有更多，敬请期待……

## 参与开发

```bash
pnpm install && pnpm build   # 先构建：core 的导出指向 dist/
pnpm dev                     # 服务端 + Web 一起启动（带前缀日志，依赖只构建一次）
```

用编码 Agent 开发本仓库：开发用的 Skill 在 `.agents/skills/` 下（`penguin-harness-dev`、`penguin-harness-frontend`、`penguin-harness-manual-test`、`penguin-harness-writing`）。Claude Code 通过 `.claude` → `.agents` 软链接直接加载，无需安装；换用其他 Agent 时，把 `.agents/skills/*` 链接或复制到它读取 Skill 的目录即可。

完整的 Workspace 开发指南见 [CONTRIBUTING.md](.github/CONTRIBUTING.md)：开发命令、质量门禁、仓库布局和 changelog 规则。

## 加入社区，一起探索自进化的未来

有问题欢迎提问，或提交 Issue 与 PR。

- [Discord](https://discord.gg/eFHKqqcU3D)：和团队及其他开发者交流。
- [X（Twitter）](https://x.com/code_hiyouga)：产品更新与发布消息。
- [微信群](https://github.com/Prism-Shadow/penguin-harness-community/blob/main/assets/wechat/penguin.jpg)：中文交流群。
- [GitHub](https://github.com/Prism-Shadow/penguin-harness)：源码、Issue 和 PR。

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

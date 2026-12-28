---
title: "Personal Agent 需要 Agent 原生云电脑"
date: 2026-10-19
category: perspectives
excerpt: "Personal Agent 跨任务工作需要持久的运行环境。这台 Agent 原生云电脑应预装带适配接口的软件，并统一管理应用连接。"
---

Personal Agent 是面向个人用户、支持长期工作的 Agent，需要在用户离开对话后跨任务持续使用软件、推进工作。从系统构成来看，**Personal Agent = 模型 + Agent Loop + 运行环境**。目前，模型厂商正通过面向 Agent 环境的后训练不断提升模型能力，Agent Loop 的核心形态也已相对稳定；真正决定 Personal Agent 能否长期稳定工作的瓶颈，正在向运行环境转移。

但在运行环境上，现有方案仍难以支撑这种长期工作：临时沙箱在会话结束后就会重置销毁，留不住文件与进度；传统桌面则是为人操作图形界面设计的，缺少供 Agent 直接调用的软件接口；应用账号与授权也分散在各应用或会话中单独配置，难以统一复用。因此，我们认为 Personal Agent 需要一台 **Agent 原生云电脑**：它在云端持续在线并保留文件、配置与执行状态，配备带 CLI、API 或 MCP 等适配接口的软件，同时统一管理应用连接。即使本地关机或切换任务，云电脑也能支撑 Personal Agent 持续推进并完成长期工作。

## Personal Agent 的长期工作需要

以 2026 年 9 月 Meta 推出的 Muse 为例，这类 Personal Agent 能够在用户授权后处理邮件、预订行程，并在用户离开对话后继续执行任务[^1]。要支撑这种持续使用软件的工作方式，这三层各自承担不同的职责：模型根据目标和当前进展判断下一步操作；Agent Loop 负责组织执行循环，将操作交给工具执行，再把结果交回模型供下一轮判断；而运行环境则提供工具所需的软件、文件与应用连接，并保留执行状态。目前，这三层正处于不同的演进阶段。

<figure class="post-figure personal-agent-figure" data-figure="personal-agent-three-parts" lang="zh" aria-label="Personal Agent 的三层职责分工"><div class="pa-grid"><div class="pa-card pa-model"><div class="pa-illustration" aria-hidden="true"><svg class="pa-icon" viewBox="0 0 160 128" focusable="false"><path d="M80 70V20M80 70L30 50M80 70L130 50M80 70L35 108M80 70L125 108M30 50L35 108M130 50L125 108"/><circle class="pa-icon-soft" cx="80" cy="20" r="13"/><circle class="pa-icon-soft" cx="30" cy="50" r="12"/><circle class="pa-icon-soft" cx="130" cy="50" r="12"/><circle class="pa-icon-soft" cx="35" cy="108" r="12"/><circle class="pa-icon-soft" cx="125" cy="108" r="12"/><circle class="pa-icon-fill" cx="80" cy="70" r="17"/></svg></div><div class="pa-body"><div class="pa-header"><div class="pa-name">模型</div><div class="pa-status">厂商持续训练</div></div><div class="pa-role">判断下一步</div></div></div><div class="pa-card pa-runtime"><div class="pa-illustration" aria-hidden="true"><svg class="pa-icon" viewBox="0 0 160 136" focusable="false"><path class="pa-icon-soft" d="M30 58C32 28 61 10 91 16C106 19 119 28 126 41L137 30L141 70L102 65L113 54C108 44 98 37 87 34C65 30 45 42 43 61Z"/><path class="pa-icon-fill" d="M130 77C128 107 99 125 69 119C54 116 41 107 34 94L23 105L19 65L58 70L47 81C52 91 62 98 73 101C95 105 115 93 117 74Z"/></svg></div><div class="pa-body"><div class="pa-header"><div class="pa-name">Agent Loop</div><div class="pa-status">核心形态稳定</div></div><div class="pa-role">组织执行循环</div></div></div><div class="pa-card pa-environment pa-card-focus"><div class="pa-illustration" aria-hidden="true"><svg class="pa-icon" viewBox="0 0 168 136" focusable="false"><path class="pa-icon-soft" d="M38 94H131C145 94 156 84 156 71C156 55 144 44 130 44C126 25 111 14 93 17C77 19 66 29 62 43C54 36 43 36 33 41C22 47 18 57 20 67C10 71 7 79 10 86C14 94 25 94 38 94Z"/><rect class="pa-icon-paper" x="51" y="61" width="78" height="53" rx="6"/><path d="M60 72H63M70 72H73M80 72H83"/><rect class="pa-icon-fill" x="60" y="81" width="60" height="25" rx="2"/><path class="pa-icon-soft" d="M44 114H136V119C136 125 132 128 126 128H54C48 128 44 125 44 119Z"/><path d="M77 115H103"/></svg></div><div class="pa-body"><div class="pa-header"><div class="pa-name">运行环境</div><div class="pa-status">我们的建设重点</div></div><div class="pa-role">提供软件、文件与应用连接，并保留执行状态</div></div></div></div></figure>

## Agent 原生云电脑

从这三层的演进现状来看，**我们将建设重点放在运行环境上**。在模型层，厂商正通过面向 Agent 环境的后训练持续提升模型能力，例如 DeepSeek-V3.2 就构建了 1,800 余个带工具与验证机制的合成环境[^2]。Agent Loop 的核心形态也已相对稳定。相比之下，现有运行环境虽已具备基础执行与部分持久化能力，但距离支撑长期协作仍有很大探索空间。

要支撑这种长期协作，Personal Agent 需要的不是临时沙箱或受限于本地设备的终端，而是**一台独立、长期在线的 Agent 原生云电脑**。一方面，本地设备会关机、单次对话会结束，只有持续在线的云端环境才能保证后台任务持续运行，并将文件、配置与执行状态留存至后续任务；另一方面，将软件、授权与工作成果保留在独立的云电脑上，即使模型升级或切换 Agent，用户仍能沿用原有环境，无需重复配置。

## 运行环境需要跨任务持久化

按任务创建和回收的环境，通常会在会话结束后重置或删除。例如，Windows 365 for Agents 允许活跃会话跨天运行，但会话释放后会重置云电脑并将其归还资源池[^3]。未另行保存的工作文件、软件配置和处理进度都会随之丢失。即使保留了聊天记录和最终产出，后续任务仍需重新配置环境，才能接续未完成的工作。

根据任务形态的不同，**运行环境的跨任务延续需要兼顾状态留存与常驻运行**。例如，Manus 的常驻云电脑既能跨任务留存文件与工具，也能持续在线运行后台脚本[^4]；对阶段性暂停的任务，环境还可以支持内存与进程状态的保存和恢复。Agent 原生云电脑正是基于这些持久化能力，让工作状态得以跨越单次会话留存下来。

## Agent 需要提供适配接口的软件

任务的持续推进还取决于环境中有哪些软件，以及 Agent 如何使用它们。从软件供给与访问方式看，可以分为三个层次：基础沙箱镜像、仅提供 GUI 的桌面应用，以及带适配接口的应用。

第一层是基础沙箱镜像，提供操作系统、语言运行时和开发工具，让 Agent 能够执行代码、管理文件和安装依赖。E2B 的默认 `base` 镜像就基于 Debian，预装 Python、Node.js 等开发工具[^5]，桌面环境和办公软件则需要另行配置。这类镜像提供了运行软件的基础。

第二层是仅提供图形界面（GUI）的桌面应用。安装这些应用后，Agent 可以使用任务所需的软件功能，但仍要通过界面完成操作。它需要反复识别界面、点击和输入，不仅增加执行开销，也容易受布局变化影响。

第三层是带适配接口的应用，通过命令行（CLI）、API 或 MCP 工具开放可调用的操作，并明确每项操作的输入参数、执行结果和错误信息。例如，修改表格数据时，Agent 可以指定工作表、单元格与内容，调用写入操作并读取结果。**适配接口让 Agent 直接表达要完成的操作，减少围绕界面的中间步骤**。对于尚未开放接口的功能，Agent 仍可通过 GUI 完成操作，两种方式可以在同一任务中配合使用。

<figure class="post-figure agent-software-figure" data-figure="personal-agent-software-stack" lang="zh" aria-label="Agent 软件访问的三个层次：自下而上为基础沙箱镜像、GUI 桌面应用和带 Agent 适配接口的应用。"><div class="as-stack"><div class="as-card as-card-focus"><div class="as-illustration" aria-hidden="true"><svg class="as-icon" viewBox="0 0 128 128" focusable="false"><rect class="as-icon-soft" x="20" y="12" width="88" height="60" rx="8"/><path d="M20 30H108M30 22H31M41 22H42M52 22H53M49 42L39 51L49 60M79 42L89 51L79 60M69 41L59 61M64 72V88M32 99V88H96V99"/><circle class="as-icon-paper" cx="32" cy="109" r="10"/><circle class="as-icon-paper" cx="96" cy="109" r="10"/></svg></div><div class="as-content"><div class="as-name"><span class="as-phrase">带 Agent</span> <span class="as-phrase">适配接口的应用</span></div><div class="as-role">直接调用软件功能，未开放部分配合 GUI</div></div></div><div class="as-arrow"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21V4M5 11L12 4L19 11"/></svg><span class="as-arrow-label">开放 CLI / API / MCP 接口</span></div><div class="as-card"><div class="as-illustration" aria-hidden="true"><svg class="as-icon" viewBox="0 0 128 128" focusable="false"><rect class="as-icon-paper" x="14" y="18" width="100" height="78" rx="8"/><path d="M14 38H114M25 28H26M36 28H37M47 28H48"/><rect class="as-icon-fill" x="24" y="49" width="29" height="33" rx="4"/><path d="M65 53H99M65 65H93"/><path class="as-icon-paper" d="M82 74L113 93L100 97L107 111L98 116L91 102L81 112Z"/></svg></div><div class="as-content"><div class="as-name">GUI 桌面应用</div><div class="as-role">通过界面操作软件</div></div></div><div class="as-arrow"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21V4M5 11L12 4L19 11"/></svg><span class="as-arrow-label">安装桌面环境与办公应用</span></div><div class="as-card"><div class="as-illustration" aria-hidden="true"><svg class="as-icon" viewBox="0 0 128 128" focusable="false"><rect class="as-icon-paper" x="10" y="22" width="96" height="78" rx="8"/><path d="M10 42H106M21 32H22M32 32H33M43 32H44M24 58L37 70L24 82M45 82H58"/><path class="as-icon-paper" d="M86 72H102L116 86V117H80V78C80 74 82 72 86 72Z"/><path d="M102 72V86H116M88 96H107M88 104H107M88 112H100"/></svg></div><div class="as-content"><div class="as-name">基础沙箱镜像</div><div class="as-role">执行代码、管理文件</div></div></div></div></figure>

已有研究也表明，适配接口有助于提升 Agent 的执行效率。例如，在办公任务中，优先调用 API 的 AXIS 将 Microsoft Word 编辑耗时比人工缩短 65%–70%[^6]；结合 API 与 GUI 的 UFO2 则将平均操作步数比纯 GUI 方案减少 58.5%[^7]。因此，Agent 原生云电脑应一并提供任务所需的软件与适配接口，让 Agent 能够高效调用功能并检查结果；涉及用户应用与数据时，还需由机器统一管理连接与授权。

## 应用连接应由机器统一管理
Agent 通过软件接口访问用户的邮件、日历等应用时，需要相应的连接与授权。这些应用会在不同任务中反复使用。如果连接只保存在某个 Agent 或某次对话的配置中，切换 Agent 或开启新对话就可能需要重新接入。要支撑跨任务的持续工作，应用连接需要在运行环境中长期保留，并供不同 Agent 按需使用。

**我们希望由机器统一管理应用连接，让不同 Agent 在各自的授权范围内复用**。用户在机器上完成应用接入后，可以分别指定哪些 Agent 能使用这一连接，以及允许它们执行哪些操作。机器在每次调用时检查这些权限，用户也可以在同一处调整或撤销授权。这样，新增 Agent 时只需分配所需权限，已有连接可以继续使用。例如，Anthropic 的 Managed Agents 将凭证存入保险库，通过代理完成 MCP 调用，使 Harness 无需接触真实凭证[^8]。

## PenguinHarness 当前的进展

PenguinHarness 已支持在用户已有的远程主机上运行 Agent，使任务执行与本地终端分开：远端服务负责运行 Agent、执行命令并保存工作文件与会话记录，在服务正常运行时，已启动的任务可在本地电脑关机后继续执行；用户可以通过「机器管理」接入可经 SSH 访问的 Linux、macOS 或 Windows 主机，并选择目标主机上的工作目录。在应用接入方面，PenguinHarness 也已支持 MCP 工具调用、应用密钥保存和浏览器登录。

<figure class="post-figure machine-progress-figure" data-figure="personal-agent-machines" lang="zh"><img src="/blog-assets/personal-agent-machines.jpg" alt="PenguinHarness「机器管理」页面，展示本地主机 workstation 和通过 SSH 接入的远程主机 devbox。" width="2560" height="716" loading="lazy" decoding="async"/><figcaption>「机器管理」统一展示已接入的主机，用户可选择目标主机运行 Agent。</figcaption></figure>

[^1]: [Introducing Muse: The World’s First Personal AI Agent Built for Everyone | Meta](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/)
[^2]: [DeepSeek-V3.2: Pushing the Frontier of Open Large Language Models](https://arxiv.org/abs/2512.02556)
[^3]: [Agent session lifecycle | Windows 365 for Agents](https://learn.microsoft.com/en-us/windows-365/agents/agent-session-lifecycle)
[^4]: [Introducing Cloud Computer: Lowering the Barrier to Building](https://manus.im/blog/manus-cloud-computer)
[^5]: [Base image | E2B Docs](https://docs.e2b.dev/template/base-image#default-e2b-base-image)
[^6]: [AXIS: Efficient Human-Agent-Computer Interaction with API-First LLM-Based Agents](https://arxiv.org/abs/2409.17140)
[^7]: [UFO2: The Desktop AgentOS](https://arxiv.org/abs/2504.14603)
[^8]: [Scaling Managed Agents: Decoupling the brain from the hands | Anthropic](https://www.anthropic.com/research/managed-agents)

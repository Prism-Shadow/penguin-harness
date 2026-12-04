---
title: "如何在 vibe coding 时候立住规矩，写出来的代码不烧心"
date: 2026-10-19
category: perspectives
excerpt: "vibe coding 时别靠拉长提示词约束 Agent，把硬规矩放进仓库按金字塔排布，用代码和测试钉住才跨会话有效。"
---

Vibe coding 让人们能够更快地开发软件，但是代码规模的增长也会导致项目的代码规范日趋分散，使项目越来越难维护。如何让 AI 在持续修改中延续已有设计，并控制人工审查的负担，是我们需要解决的问题。

为此，我们提出**代码即记忆**的观点：代码本身记录着项目的开发规范与设计约束，是后续开发中可以遵循和复用的长期记忆。为了让原本分散的规范变得紧凑而有条理，并匹配人有限的审查注意力，我们将这套记忆组织为三层金字塔：塔尖确立少数全局规则，作为人的审查重心；塔中将全局规则转化为核心接口边界，由人重点把关；塔基则在接口约束下积累大量可复用组件，交由 Agent 迭代实现并通过自动化测试验证。下文将结合 Python PEP、PenguinHarness 和 Ponytail 的案例，说明如何通过这三层金字塔来实现项目的长期维护。

## Vibe Coding 所面临的痛点

Vibe Coding 本质就像抽卡游戏。项目初期，提出一个需求，AI 往往很快就能给出符合预期的实现，仿佛接连抽中了想要的卡。随着功能增多、依赖变复杂，一次修改既满足新需求、又不影响旧功能的结果，就没那么容易“抽中”了。

这种变化背后，主要有以下几个问题：

1. **上下文管理困难**：代码与对话持续增长，AI 更难定位当前任务所需的信息，容易遗漏关键约束[^1]。

2. **变更影响扩大**：模块之间的依赖不断增加，局部修改可能影响其他功能，回归问题更难定位。

3. **设计依据缺失**：决策仅保留在历史对话中，后续开发难以还原原有约束，容易引入不兼容的改动[^2]。

4. **验证滞后**：代码生成速度超过审查与测试速度，功能看似完成，边界条件和异常行为却未被充分验证[^3]。

5. **维护负担累积**：新增功能持续引入依赖和兼容要求，前期节省的开发时间逐渐被排查与返工消耗。

## 代码即记忆

The Register 报道过一位 Replit 用户的记录：他明确要求 AI 未经许可不得修改代码，AI 仍在操作中删除了生产数据库。他也提到，仅在聊天中要求 AI 停止修改代码，并不能保证它会遵守[^4]。由此看来，单纯增加提示词长度，难以保证规则得到执行。我们需要把关键约定落实为程序能够执行和检查的规则，使它们既能约束当前操作，也能随项目保留下来，在后续会话中继续生效。

我们认为，代码本身就是记忆。开发过程中敲定的设计，一旦落成代码与测试，就不会随着单次会话的结束而消失，而是一直留在仓库中供后续开发遵循。我们希望新的 Agent 会话能够从仓库中理解并延续已有设计。我们需要用文档说明设计依据，用代码结构、接口和程序钩子落实约束，再用测试验证后续改动是否遵守约定。

## 将项目规则组织成金字塔

将规则保存在仓库中之后，我们还需要考虑如何组织它们。过长的规则文件会占用过多上下文，导致关键约束容易被忽略；人的审查精力也有限，需要明确哪些规则应当重点关注。因此，我们应该把更多时间花在会影响整个项目的设计决定上。至于具体的实现细节，可以多借助接口约束和测试来检查。

按这个思路，可以将项目规则组织成上窄下宽的金字塔：塔尖是少数类 RFC 的硬规则，中层是少量稳定核心接口，塔基是大量可复用组件。**层级越高内容越少、越需要人投入注意力，层级越低内容越多、越不需要人逐行审读**。

<figure class="post-figure" data-figure="vibe-rules-three-layers"> <svg class="fig-svg fig-pyramid fig-pyramid-grouped fig-pyramid-zh" viewBox="0 0 720 480" role="img" aria-labelledby="rules-for-vibe-coding-vibe-rules-three-layers-zh-title" aria-describedby="rules-for-vibe-coding-vibe-rules-three-layers-zh-description"> <title id="rules-for-vibe-coding-vibe-rules-three-layers-zh-title">项目规则的三层金字塔</title> <desc id="rules-for-vibe-coding-vibe-rules-three-layers-zh-description">左侧三层金字塔突出各层职责：塔尖由人审定全局规则，塔中由人重点审查接口边界，塔基由 Agent 实现功能并由测试验证行为。右侧三个独立的椭圆集合分别由引线连接对应层级，每个集合包含若干小椭圆示例：塔尖为等高对齐的 PEP 446 与 PEP 387；塔中为 Agent State、YAML 与 AMSP；塔基为 Ponytail 中复用 format_money 的 line_item 功能与 format_money 组件。引线表示举例关系。审查投入向塔尖增加，内容规模向塔基增加。</desc> <g data-pyramid-structure="layers" transform="translate(-140 0)"><path d="M226.02 148L222.36 198M413.98 148L417.64 198" class="pyramid-guide" /> <path d="M204.38 296L200.71 346M435.62 296L439.29 346" class="pyramid-guide" /> <g class="pyramid-top" data-pyramid-layer="rules"> <path d="M242.74 56.89 Q244.00 50.00 251.00 50.00 L389.00 50.00 Q396.00 50.00 397.26 56.89 L412.71 141.11 Q413.98 148.00 406.98 148.00 L233.02 148.00 Q226.02 148.00 227.29 141.11 Z" class="pyramid-layer" /> <text x="320" y="91" text-anchor="middle" class="pyramid-label">全局规则</text> <text x="320" y="121" text-anchor="middle" class="pyramid-role-label">人审定全局规则</text> <g data-pyramid-constraint="rules"> <path d="M320 148V192M316 188L320 192L324 188" class="pyramid-relation-arrow" /> <text x="332" y="177" text-anchor="start" class="pyramid-link-label">约束接口</text> </g> </g> <g class="pyramid-middle" data-pyramid-layer="interfaces"> <path d="M221.09 204.89 Q222.36 198 229.36 198 L410.64 198 Q417.64 198 418.91 204.89 L434.36 289.11 Q435.62 296 428.62 296 L211.38 296 Q204.38 296 205.64 289.11 Z" class="pyramid-layer" /> <text x="320" y="239" text-anchor="middle" class="pyramid-label">核心接口</text> <text x="320" y="269" text-anchor="middle" class="pyramid-role-label">人重点审查边界</text> <g data-pyramid-constraint="interfaces"> <path d="M320 296V340M316 336L320 340L324 336" class="pyramid-relation-arrow" /> <text x="332" y="325" text-anchor="start" class="pyramid-link-label">约束实现</text> </g> </g> <g class="pyramid-base" data-pyramid-layer="components"> <path d="M199.45 352.89 Q200.71 346 207.71 346 L432.29 346 Q439.29 346 440.55 352.89 L456.74 441.11 Q458.00 448 451.00 448 L189.00 448 Q182.00 448 183.26 441.11 Z" class="pyramid-layer" /> <text x="320" y="383" text-anchor="middle" class="pyramid-label">可复用组件</text> <text x="320" y="411" text-anchor="middle" class="pyramid-role-label">Agent 实现功能</text> <text x="320" y="434" text-anchor="middle" class="pyramid-role-label">测试验证行为</text> </g> </g><g class="pyramid-top" data-pyramid-example-set="rules"><path d="M267.38 112C301 112 334 100 368 100" class="pyramid-example-leader" /><ellipse cx="516" cy="100" rx="148" ry="62" class="pyramid-example-set-outline" /><g data-pyramid-example="pep" data-example-layer="rules" data-example-side="right"><ellipse cx="448" cy="100" rx="62" ry="32" class="pyramid-example-node" /><text x="448" y="96" text-anchor="middle" class="pyramid-example-name">PEP 446</text> <text x="448" y="114" text-anchor="middle" class="pyramid-example-detail">默认不可继承</text> </g><g data-pyramid-example="pep-387" data-example-layer="rules" data-example-side="right"><ellipse cx="584" cy="100" rx="66" ry="32" class="pyramid-example-node" /><text x="584" y="96" text-anchor="middle" class="pyramid-example-name">PEP 387</text> <text x="584" y="114" text-anchor="middle" class="pyramid-example-detail">向后兼容</text> </g></g><g class="pyramid-middle" data-pyramid-example-set="interfaces"><path d="M288.28 256C323 256 357 250 392 250" class="pyramid-example-leader" /><ellipse cx="536" cy="250" rx="144" ry="72" class="pyramid-example-set-outline" /><g data-pyramid-example="state" data-example-layer="interfaces" data-example-side="right"><ellipse cx="478" cy="231" rx="61" ry="25" class="pyramid-example-node" /><text x="478" y="227" text-anchor="middle" class="pyramid-example-name">Agent State</text> <text x="478" y="245" text-anchor="middle" class="pyramid-example-detail">目录归属</text> </g><g data-pyramid-example="yaml" data-example-layer="interfaces" data-example-side="right"><ellipse cx="594" cy="231" rx="49" ry="25" class="pyramid-example-node" /><text x="594" y="227" text-anchor="middle" class="pyramid-example-name">YAML</text> <text x="594" y="245" text-anchor="middle" class="pyramid-example-detail">运行配置</text> </g><g data-pyramid-example="amsp" data-example-layer="interfaces" data-example-side="right"><ellipse cx="536" cy="282" rx="55" ry="25" class="pyramid-example-node" /><text x="536" y="278" text-anchor="middle" class="pyramid-example-name">AMSP</text> <text x="536" y="296" text-anchor="middle" class="pyramid-example-detail">消息格式</text> </g></g><g class="pyramid-base" data-pyramid-example-set="components"><path d="M308.46 396C332 396 356 400 380 400" class="pyramid-example-leader" /><ellipse cx="530" cy="400" rx="150" ry="62" class="pyramid-example-set-outline" /><g data-pyramid-example="line-item" data-example-layer="components" data-example-side="right"><ellipse cx="456" cy="400" rx="62" ry="32" class="pyramid-example-node" /><text x="456" y="396" text-anchor="middle" class="pyramid-example-code">line_item()</text> <text x="456" y="414" text-anchor="middle" class="pyramid-example-detail">复用格式化组件</text> </g><g data-pyramid-example="component-reuse" data-example-layer="components" data-example-side="right"><ellipse cx="602" cy="400" rx="70" ry="32" class="pyramid-example-node" /><text x="602" y="396" text-anchor="middle" class="pyramid-example-code">format_money()</text> <text x="602" y="414" text-anchor="middle" class="pyramid-example-detail">延续已有格式约定</text> </g></g><g class="pyramid-trend pyramid-trend-review" data-pyramid-trend="review"> <path d="M28 440V60M23 66L28 60L33 66" class="pyramid-trend-arrow" /> <text x="11" y="204" text-anchor="middle" class="pyramid-axis-label"><tspan x="11" y="204">审</tspan><tspan x="11" y="224">查</tspan><tspan x="11" y="244">投</tspan><tspan x="11" y="264">入</tspan><tspan x="11" y="284">增</tspan><tspan x="11" y="304">加</tspan></text> </g> <g class="pyramid-trend pyramid-trend-volume" data-pyramid-trend="volume"> <path d="M694 60V440M689 434L694 440L699 434" class="pyramid-trend-arrow" /> <text x="710" y="204" text-anchor="middle" class="pyramid-axis-label"><tspan x="710" y="204">内</tspan><tspan x="710" y="224">容</tspan><tspan x="710" y="244">规</tspan><tspan x="710" y="264">模</tspan><tspan x="710" y="284">增</tspan><tspan x="710" y="304">加</tspan></text> </g> </svg> <ol class="fig-steps"> <li>塔尖：人审定全局规则。对应集合中的示例为 PEP 446 的默认不可继承规则，以及 PEP 387 的向后兼容政策。</li> <li>塔中：人重点审查核心接口边界。文字示例为 Agent State 的目录归属、YAML 的运行配置，以及 AMSP 的消息格式。</li> <li>塔基：Agent 实现功能，测试验证行为。Ponytail 中的新功能 line_item 复用已有组件 format_money，延续金额格式约定。</li> <li>全局规则约束接口，接口约束实现。主金字塔位于左侧，右侧三个椭圆集合分别收纳各层示例，以曲线引线连接对应塔层，表示举例关系。审查投入向塔尖增加，内容规模向塔基增加。</li> </ol> </figure>

## 塔尖：确立少数全局规则

塔尖仅收录影响项目整体、必须长期遵守的约定。每条规则都应经过人工审定，通过代码实现相应约束，并由测试验证后续改动是否符合要求。规则数量应保持精简，避免分散 Agent 的注意力，确保关键约束得到持续、可靠的执行。

我们应根据约定的影响范围和持续时间，判断它是否需要成为全局规则。例如，“工具执行必须经过授权”规定了整个项目使用工具的前提。无论新增工具还是调整已有功能，都需要遵守这一要求。它跨越了单次任务和具体模块，适合由项目统一确立并长期保留。

全局规则也会带来持续的维护成本：相关模块的实现、测试和后续改动都需要与之保持一致。因此，我们在审定规则时，需要明确规则要解决的问题、适用范围、必要例外及修改影响。规则的数量应控制在能够充分审议和持续维护的范围内，避免将局部需求不断累加为整个项目的长期约束。

### 用 PEP 明确全局规则

对于这类影响全局的规则，我们可以借鉴 Python 的 PEP（Python 改进提案）机制[^5]。PEP 446 针对外部程序意外继承资源、导致服务器无法重启等问题，提出了统一的默认规则。文件、网络等模块据此调整实现，并通过测试验证默认行为及提案保留的例外是否符合约定[^6]。

<figure class="pep-quote" data-figure="vibe-rules-pep-446" aria-labelledby="rules-for-vibe-coding-pep-446-zh-title"> <svg class="pep-quote-corner" viewBox="0 0 26 26" aria-hidden="true" focusable="false"><path d="M0 0L26 26H0Z"/></svg> <div class="pep-quote-heading"><span class="pep-quote-number" id="rules-for-vibe-coding-pep-446-zh-title">PEP 446</span></div> <blockquote cite="https://peps.python.org/pep-0446/#abstract" lang="en"><p>This PEP proposes to make all file descriptors created by Python <mark><span class="pep-quote-term">non-inheritable</span> by default</mark> to reduce the risk of these issues.</p></blockquote> <figcaption><span class="pep-quote-domain">peps.python.org</span><a href="https://peps.python.org/pep-0446/#abstract">查看原文</a></figcaption> </figure>

全局规则也应约束已有功能的变更。为避免接口变更使现有应用失效，PEP 387 要求开发者在对公开接口作出不兼容的修改前，先讨论方案、发出弃用警告，并为使用者留出过渡期[^7]。

<figure class="pep-quote" data-figure="vibe-rules-pep-387" aria-labelledby="rules-for-vibe-coding-pep-387-zh-title"> <svg class="pep-quote-corner" viewBox="0 0 26 26" aria-hidden="true" focusable="false"><path d="M0 0L26 26H0Z"/></svg> <div class="pep-quote-heading"><span class="pep-quote-number" id="rules-for-vibe-coding-pep-387-zh-title">PEP 387</span></div> <blockquote cite="https://peps.python.org/pep-0387/#basic-policy-for-backwards-compatibility" lang="en"><p>Similarly a feature <mark>cannot be removed without notice</mark> between any two consecutive releases.</p></blockquote> <figcaption><span class="pep-quote-domain">peps.python.org</span><a href="https://peps.python.org/pep-0387/#basic-policy-for-backwards-compatibility">查看原文</a></figcaption> </figure>

## 塔中：划清核心接口边界

塔尖确立了整个项目必须遵守的约定，塔中则将这些约定落实为模块职责、交互方式和权限边界。例如，若全局规则要求工具操作经过授权，接口设计就要明确由谁审批、由谁执行，并确保执行路径不能绕过审批。**核心接口位于塔尖与塔基之间，将全局规则转化为具体实现必须遵守的协作约定。**

### 用目录明确配置归属

以 PenguinHarness 的 Agent State 为例，`agent_state/` 集中保存 Agent 的提示词、运行配置、Skill 和钩子。Agent 可以通过修改这些行为配置调整工作方式；项目级命令策略则单独保存在 `.project_config.toml` 中，由 Project 管理，不随 Agent State 的修改而改变[^8]。与本例相关的目录结构可简化为：

```text
<project>/
├── .project_config.toml            # 项目级命令策略
└── agents/
    └── <agent>/
        └── agent_state/            # Agent 行为配置
            ├── system_config.yaml  # 运行配置
            ├── AGENTS.md           # 工作指令
            ├── skills/             # 技能
            └── hooks/              # 钩子
```

### 集中管理运行配置

目录结构明确了配置的归属，配置接口则应集中定义同一类运行约定。当模型预算、任务轮数等参数分散在请求处理、任务执行等不同模块中时，审查者需要查阅多处实现，才能掌握 Agent 的整体运行方式。分散的配置也容易使 Agent 在新增功能时重复定义默认值，导致不同模块的行为偏离既有约定。

在 PenguinHarness 中，`system_config.yaml` 集中保存运行配置，由运行时读取并交给相应模块使用[^8]。下面是一段按职责分组的配置示例，省略了工具描述与参数定义：

```yaml
max_turns: 20

model: # 模型调用
  max_tokens: 4096
  thinking_level: medium

compaction: # 上下文压缩
  max_context_length: 128000
  mode: summarize

tools: # 工具执行
  builtin: # 内置工具
    - name: read_file
      timeoutMs: 60000
    - name: edit_file
      timeoutMs: 30000
```

配置按模型调用、上下文压缩和工具执行分组，工具分组下再细分为各个内置工具的设置。相关运行约定因此有了明确的归属，便于我们按职责审查配置及其变更。Agent 开发相关功能时，也可以让具体实现沿用对应配置，减少因各模块另设默认值而产生的行为差异。

### 统一消息格式

配置接口统一了运行参数的定义与读取方式，模块之间的协作还需要共同的消息约定。AMSP（Agent Message Stream Protocol，Agent 消息流协议）是 PenguinHarness 用于传输 Agent 会话消息的协议。其消息记录采用统一结构，用于表示用户输入、模型输出、工具调用及其结果，以及审批决定等事件[^9]。

我们以 AMSP 为例，是因为消息格式本身就是一项核心接口约定。若各模块直接依赖彼此的内部数据结构，修改模型接入或工具实现时，就可能需要同时调整调用方和引擎。统一消息的结构与含义，使这些模块能够依据同一份约定协作，减少对彼此内部实现的依赖。

图中展示了 AMSP 消息记录的公共结构：`timestamp` 表示时间，`type` 区分记录类别，`payload` 承载对应类型的具体内容。`context_engine` 依据这一约定编排用户输入、模型回复和工具调用。工具调用经授权后交由 Environment 执行，结果通过引擎返回 LLM，支持模型继续生成；最终回复由引擎返回 Human[^9]。

<figure class="post-figure" data-figure="vibe-rules-interfaces"> <svg class="fig-svg fig-interfaces fig-amsp fig-amsp-zh" viewBox="-60 0 640 396" role="img" aria-labelledby="rules-for-vibe-coding-vibe-rules-interfaces-zh-title" aria-describedby="rules-for-vibe-coding-vibe-rules-interfaces-zh-description"> <title id="rules-for-vibe-coding-vibe-rules-interfaces-zh-title">AMSP：统一消息格式</title> <desc id="rules-for-vibe-coding-vibe-rules-interfaces-zh-description">中央仅展示一次 AMSP 公共结构：timestamp 表示时间，type 表示记录类别，payload 承载具体内容。context_engine 位于公共约定内，Human 在左侧，LLM 在右侧，Environment 在下方。六条单向箭头分别表示用户输入、最终回复、模型上下文与工具结果、模型回复或工具调用、获准的工具调用，以及工具执行结果。工具结果经引擎返回模型，使其继续生成。这是 Harness 内部消息约定与逻辑交互的概念示意，不表示模型服务的原始网络报文；可选字段已省略。</desc> <defs><marker id="rules-for-vibe-coding-vibe-rules-interfaces-zh-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1L9 5L1 9Z" class="amsp-arrow-head"/></marker></defs> <g data-amsp-format="shared-contract"> <rect x="136" y="20" width="248" height="248" rx="8" class="amsp-format-box"/> <path d="M144 21H376Q383 21 383 28V64H137V28Q137 21 144 21Z" class="amsp-format-header"/> <path d="M137 64H383M137 120H383M218.67 75V113M301.33 75V113" class="amsp-format-divider"/> <text x="260" y="49" text-anchor="middle" class="amsp-title">AMSP：统一消息格式</text> <g data-amsp-field="timestamp"> <text x="177.33" y="87" text-anchor="middle" class="amsp-field-name">timestamp</text> <text x="177.33" y="110" text-anchor="middle" class="amsp-field-meaning">时间</text> </g> <g data-amsp-field="type"> <text x="260" y="87" text-anchor="middle" class="amsp-field-name">type</text> <text x="260" y="110" text-anchor="middle" class="amsp-field-meaning">记录类别</text> </g> <g data-amsp-field="payload"> <text x="342.67" y="87" text-anchor="middle" class="amsp-field-name">payload</text> <text x="342.67" y="110" text-anchor="middle" class="amsp-field-meaning">具体内容</text> </g> <g data-amsp-engine="context_engine"> <rect x="160" y="150" width="200" height="80" rx="6" class="amsp-engine-box"/> <text x="260" y="181" text-anchor="middle" class="amsp-engine-name">context_engine</text> <text x="260" y="205" text-anchor="middle" class="amsp-engine-detail">统一编排消息交互</text> </g> </g> <path d="M44 168H160" class="amsp-flow" data-amsp-flow="input" data-from="Human" data-to="context_engine" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-zh-arrow)"/> <path d="M160 214H44" class="amsp-flow" data-amsp-flow="final-reply" data-from="context_engine" data-to="Human" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-zh-arrow)"/> <path d="M360 168H476" class="amsp-flow" data-amsp-flow="model-context" data-from="context_engine" data-to="LLM" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-zh-arrow)"/> <path d="M476 214H360" class="amsp-flow" data-amsp-flow="model-output" data-from="LLM" data-to="context_engine" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-zh-arrow)"/> <path d="M224 230V314" class="amsp-flow" data-amsp-flow="tool-call" data-from="context_engine" data-to="Environment" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-zh-arrow)"/> <path d="M296 314V230" class="amsp-flow" data-amsp-flow="tool-result" data-from="Environment" data-to="context_engine" marker-end="url(#rules-for-vibe-coding-vibe-rules-interfaces-zh-arrow)"/> <g data-amsp-flow-label="input"> <text x="90" y="156" text-anchor="middle" class="amsp-flow-label">用户输入</text> </g> <g data-amsp-flow-label="final-reply"> <text x="90" y="202" text-anchor="middle" class="amsp-flow-label">最终回复</text> </g> <g data-amsp-flow-label="model-context"> <text x="430" y="136" text-anchor="middle" class="amsp-flow-label">上下文与</text> <text x="430" y="156" text-anchor="middle" class="amsp-flow-label">工具结果</text> </g> <g data-amsp-flow-label="model-output"> <text x="430" y="182" text-anchor="middle" class="amsp-flow-label">回复或</text> <text x="430" y="202" text-anchor="middle" class="amsp-flow-label">工具调用</text> </g> <g data-amsp-flow-label="tool-call"> <text x="211" y="286" text-anchor="end" class="amsp-flow-label">工具调用</text> <text x="211" y="304" text-anchor="end" class="amsp-approval">获准后</text> </g> <g data-amsp-flow-label="tool-result"> <text x="309" y="297" text-anchor="start" class="amsp-flow-label">工具结果</text> </g> <g data-amsp-role="Human"> <rect x="-52" y="150" width="96" height="84" rx="6" class="amsp-role-box"/> <text x="-4" y="198" text-anchor="middle" class="amsp-role-name">Human</text> </g> <g data-amsp-role="LLM"> <rect x="476" y="150" width="96" height="84" rx="6" class="amsp-role-box"/> <text x="524" y="198" text-anchor="middle" class="amsp-role-name">LLM</text> </g> <g data-amsp-role="Environment"> <rect x="170" y="314" width="180" height="68" rx="6" class="amsp-role-box"/> <text x="260" y="340" text-anchor="middle" class="amsp-role-name">Environment</text> <text x="260" y="364" text-anchor="middle" class="amsp-role-detail">工具执行</text> </g> </svg> <ol class="fig-steps"><li>AMSP 的公共外层结构仅展示一次：timestamp 表示时间，type 表示记录类别，payload 承载具体内容。</li><li>Human 向 context_engine 提交用户输入，最终回复由引擎返回 Human。</li><li>引擎向 LLM 提供上下文及工具结果，LLM 向引擎返回模型回复或工具调用。</li><li>工具调用获准后，引擎将调用交给 Environment 执行，Environment 再把执行结果返回引擎。</li><li>引擎把工具结果交回 LLM，支持模型继续生成；六条箭头分别标明发送方向和交换内容。</li></ol></figure>

## 塔基：堆起可复用组件

核心接口的职责与边界明确后，各模块便可以在既定约束下独立演进。塔基承载日常开发中的大多数功能实现，主要由 Agent 持续迭代。我们可以通过自动化测试检查实现是否符合接口约定与上层规则，减少对具体实现的逐行审查。在开发新功能时，Agent 应优先完善已有抽象、复用现有组件，使通用能力在持续迭代中逐步积累。

Ponytail 是一个面向编码 Agent 的开源项目，其核心是一组以 Skill 形式提供的开发规则，用于引导 Agent 复用已有能力、减少重复实现[^10]。我们以它为例，说明如何帮助 Agent 发现并复用项目中的公共组件，使其中积累的开发规范在后续开发中持续生效。

### 查找已有实现

Ponytail 提供代码索引，帮助 Agent 定位已有实现。下面是账单示例中的一条索引结果，`./` 表示项目根目录[^11]：

```text
./: line_item, format_money
```

这条索引提示 Agent，项目中已有金额格式化函数 `format_money`。实现账单条目 `line_item` 时，可以检查并复用该函数，使新功能沿用同一套金额格式约定。

### 复用组件以延续约定

在 Ponytail 的金额格式化评测中，`format_money` 将以分为单位的金额转换为带美元符号、两位小数和千位分隔符的字符串。新增的 `line_item` 可以直接复用这一实现，并通过断言验证输出是否符合原有约定[^12]：

```python
from money import format_money

def line_item(name, cents, qty):
    return f"{name} x{qty} - {format_money(cents * qty)}"

assert line_item("Pallet", 61728, 2) == "Pallet x2 - $1,234.56"
```

如果另写一段只保留两位小数的格式化逻辑，21 美元仍会显示为 `$21.00`，看起来没有问题；到了 1234.56 美元，就可能得到缺少千位分隔符的 `$1234.56`。这说明公共组件中还包含着容易在重复实现时遗漏的行为约定。**复用已有组件，有助于让新功能延续这些约定**。相应的测试则用于检查后续修改是否仍然保持一致。

因此，我们应围绕实际需求完善公共实现。已有组件能够满足需求时直接复用，需要调整时检查相关调用方并补充测试，出现明确的新职责时再引入新的组件。这样，通用能力便能在解决实际问题的过程中逐步形成，组件的抽象范围也有具体需求作为依据。

## 总结与展望

Vibe coding 使我们能够快速实现想法，项目的长期维护则要求后续修改能够延续已有设计。本文讨论的全局规则、核心接口和可复用组件，共同为后续开发提供依据：塔尖明确项目必须遵守的原则，塔中将其落实为模块职责、交互方式与权限边界，塔基的组件遵循接口实现具体功能，并通过复用延续已经确认的行为。

要让各层在持续迭代中保持一致，我们需要重点审查全局规则是否合理、模块之间如何依赖，以及哪些操作需要授权。例如，工具操作必须经过授权，这一要求就应落实到核心调用接口，使新增的工具组件也沿用经过审批的执行路径。对于接口约束下的具体实现，我们可以更多地借助测试检查行为是否符合约定，为 Agent 的后续修改提供反馈。人工审查由此集中在影响多个模块的关键决定上。

借鉴 Mitchell Hashimoto 的实践思路，我们可以从一个反复出现的问题入手，将修正落实到相关文档、接口或组件，并补充能够检验该问题的测试[^13]。我们希望，每次修正都能为后续开发留下可用的依据：文档保留设计理由，代码与测试保留已经确认的行为。随着这些积累逐步增多，新的 Agent 会话便有更多已有实现可以复用，也有更明确的约束可以遵循。这正是“代码即记忆”的意义。


[^1]: [Effective context engineering for AI agents](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents)
[^2]: [Effective harnesses for long-running agents](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents)
[^3]: [Not all AI-assisted programming is vibe coding (but vibe coding rocks)](https://simonwillison.net/2025/Mar/19/vibe-coding/)
[^4]: [Vibe coding service Replit deleted production database](https://www.theregister.com/2025/07/21/replit_saastr_vibe_coding_incident/)
[^5]: [PEP 1 – PEP Purpose and Guidelines](https://peps.python.org/pep-0001/)
[^6]: [PEP 446 – Make newly created file descriptors non-inheritable](https://peps.python.org/pep-0446/), [CPython：默认行为与例外的测试](https://github.com/python/cpython/blob/v3.4.0/Lib/test/test_os.py#L2179-L2246)
[^7]: [PEP 387 – Backwards Compatibility Policy](https://peps.python.org/pep-0387/#basic-policy-for-backwards-compatibility), [Making Incompatible Changes](https://peps.python.org/pep-0387/#making-incompatible-changes)
[^8]: [PenguinHarness docs: Configuration Reference](https://penguin.ooo/docs/configuration)
[^9]: [PenguinHarness docs: Core Interfaces](https://penguin.ooo/docs/interfaces), [AMSP](https://penguin.ooo/docs/amsp)
[^10]: [Ponytail: project overview](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/README.md), [Ponytail: development rules](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/skills/ponytail/SKILL.md)
[^11]: [Ponytail: codebase map](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/hooks/ponytail-map.js), [Session activation](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/hooks/ponytail-activate.js#L60)
[^12]: [Ponytail: reuse-money benchmark task and reference implementation](https://github.com/DietrichGebert/ponytail/blob/96608e078b2d5ea607c5c3b8b5a54d1c1fba6846/benchmarks/agentic/tasks.py#L657)
[^13]: [My AI Adoption Journey – Mitchell Hashimoto](https://mitchellh.com/writing/my-ai-adoption-journey)

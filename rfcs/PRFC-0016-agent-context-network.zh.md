# PRFC-0016 Agent 上下文网络

[English](PRFC-0016-agent-context-network.md)

- Feature Name: `agent-context-network`
- Start Date: 2026-12-19
- Category: Meta
- Related: [PRFC-0022](./PRFC-0022-rfc-invariant.zh.md)

## Summary
[summary]: #summary

本 RFC 定义 **Agent 上下文网络（Agent Context Network）**，打通四个核心节点：**RFC**、**Reference 与 Changelog**、**决策轨迹（Decision Trajectory）**，以及基于编译器 AST 的**分析器（Analyzer）**。四个节点各自回答一类独立问题，各自维护唯一真相源，并通过稳定锚点、`git blame`、PR 与校验台账彼此跳转。Agent 读完本 RFC 即可明确两点：遇到任何问题时如何沿链路找回全部决策原因与上下文，以及面对大型代码库或复杂 PR 时如何用确定性 AST 投影为开发者无损压缩上下文，禁止用靠直觉手写的 Markdown 表格替代分析器。

## Motivation
[motivation]: #motivation

代码库增长后，人与 Agent 都会撞上两类上下文失灵。

第一类失灵来自把行为契约、长期约束、版本变化与决策过程混成一团。看一个具体的恢复场景：宿主记下一个 Session 并把机器人绑定到它的 ID，Session 还没跑过，宿主就重启了。绑定还在，可供恢复的执行记录（Trace）却不存在。这时，「创建 Session」和「恢复 Session」听起来都合理。分配新 ID 会让机器人继续指向旧 ID，直接恢复又找不到 Trace。调用者真正缺少的是一条现行契约事实：**Session 可以先有身份，后有历史。** 与此同时，维护者需要知道跨实现为何必须保住逻辑 Session 身份，升级版本的用户需要知道本次发布改了什么，评审者需要看到「分配新 ID 导致回复丢失」这个反例。把四个答案塞进同一份文档，会让现行契约难以阅读，也会让过时争论看起来像现行规则。

第二类失灵来自规模下的结构失真。当开发者请 Agent 解释 5 万行代码或审查跨多个库的复杂 PR 时，Agent 习惯先读一遍源码，再凭理解手写一张 Markdown 表格或一段伪代码流程贴进对话上下文。这种做法存在三个隐蔽缺陷：

- **静默漂移。** 源码删掉路由、改断依赖注入绑定，或用 `export *` 漏出内部边界后，手写表格丝毫不变，继续给出错误结论。
- **知识诅咒。** 刚读完源码的 Agent 会在脑中自动补全缺失连线，也会下意识抹平难看的边界泄漏，最终产出的文字读起来顺畅，却遮住了真实风险。
- **清单元噪声。** 手写摘要极易退化成文件数、行数、逗号拼接的导出符号串和普通 CRUD 方法列表，丢失真实的依赖、守卫与归属关系。

要同时解决这两类问题，必须把文档、决策历史与编译器 AST 结构投影纳入同一张边界清晰的上下文网络。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Agent 上下文网络的四个节点

Agent 或开发者提出的每类问题，都对应四个节点之一：

| 节点 | 核心问题 | 唯一真相源 | 明确排除的内容 |
| --- | --- | --- | --- |
| **RFC** | 换掉实现后哪些性质必须保留，以及为何如此？ | 设计 RFC 与具名不变量（[PRFC-0022](./PRFC-0022-rfc-invariant.zh.md#guide-level-explanation)） | 排期计划、源码 permalink、单次修复流水账 |
| **Reference 与 Changelog** | 现行调用契约是什么？各版本对用户有哪些变化？ | 公开声明 / AST 生成的代码页（Reference）与逐项变更记录（Changelog） | 被否决的补丁、设计争论、私有决策过程 |
| **Decision Trajectory** | 是什么问题、反例、反驳或取舍促成了该决定，何时重议？ | 锚定到提交与 PR 的 PR 讨论与结构化因果决策 DAG | 现行调用契约、原始私有对话、密钥凭据 |
| **Analyzer** | 代码此刻的真实结构、连线与边界健康度是什么？ | 基于编译器 AST 的确定性结构投影（`source -> Domain IR -> verified view`，如 VIL） | 靠直觉手写的表格、硬编码的模块叙述、未经核验的文字摘要 |

**规范（Specification）**回答另一个维度的问题：哪些结果必须出现、哪些禁止、哪些未作限定。答案写在定义规则的节点里，无须另建第五份文档。

### 示例一：同一个 Session 故障如何落到四个节点

回到宿主重启、机器人已绑定 Session ID 却没有 Trace 的场景。

- **Reference** 给出能让调用者选对接口的最小区别：

  > 新建 Session 时，调用 `createSession`，省略 `sessionId`。如果宿主要重建一个已记录、从未运行且没有 Trace 的 Session，调用 `createSession` 时传入原来的 `sessionId`，已有绑定才能继续找到它。如果这个 Agent 下该 ID 已有 Trace，用该 ID 创建会失败，应改用 `resumeSession`。

  （该示例用于说明契约写法，不定义 Session API。）

- **Changelog** 用过去式记录随版本发布的面向用户变化（改了什么、影响范围、PR 链接，以及破坏性变更的迁移步骤），不在磁盘上写设计理由。
- **RFC** 定义跨实现的长期约束：绑定指向逻辑 Session 而非某个运行时实例，以及设计层面为何排除了其他方案。
- **Decision Trajectory** 保存促成该改动的因果链：故障报告（问题）、分配新 ID 后机器人收不到回复（反例）、反对静默换新 ID 的意见（反驳）、改为首次生成 Trace 前沿用原 `sessionId`（纠偏）、重试幂等性的权衡（取舍），以及未来重新评估该选择的触发条件（重议条件）。
- **Analyzer** 从真实代码库 AST 投影出哪些模块注入或绑定了 `Session`、哪些路由暴露了 `createSession` 与 `resumeSession`，以及是否存在绕过边界的调用（`@unexpected`）。

这是四类职责，不代表每次 PR 都要改四处。保持契约和设计不变的重构无须改前三者；Analyzer 则会自动反映所有真实结构变化。

### 示例二：为开发者压缩 5 万行代码或大型 PR

假设开发者问 Agent：「说明这个 5 万行仓库里鉴权、HTTP 守卫与 DI 模块如何连线，并指出 PR X 改了哪些边界。」

遵循本 RFC 的 Agent **不得**通读源码后往上下文里手贴一张「组件 / 职责 / 核心导出」的直觉 Markdown 表格，而应执行以下流程：

1. 对目标包运行基于编译器 AST 的 **Analyzer**（如 VIL 或同类 AST 投影工具），确定性构建 `Domain IR` 并渲染经校验的分层结构视图（`source -> Domain IR -> verified view`）。
2. 顶层视图只呈现该领域的真实粘合原语（接口实现与 DI 绑定、中间件与守卫包裹链、状态与表归属、跨包边界），过滤掉普通 CRUD getter/setter 与被动 DTO。
3. 将真实存在的 AST 边界异味（循环依赖、未声明的跨包导入、`export *` 泄漏、无归属的环境变量读取）如实暴露在分析器台账中（`@unexpected`）。
4. 把可分层下钻的投影视图交付给开发者（从全局拓扑逐层点入具体源码声明），对有疑问的边界通过 `git blame` 与 PR 锚点跳进 **Decision Trajectory** 和对应 **RFC**。

开发者拿到的是无损结构压缩：阅读体量大幅下降、零臆造连线，且每条关系都能直接落回源码与决策因果链。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 1. 四节点边界与单一事实源

在给定范围和版本内，每类事实只有一个权威归属：

- **Reference（现行调用契约）。** 定义单个 API 在对应版本下的可观测行为。如果两种合理理解会导致不同的调用、清理或失败恢复，就补上能让调用者选对的最小区别；如果两种结果都允许且影响调用，就写明不能假定什么（例如接口接受指定 ID，本身不保证重试创建安全）。契约写在公开声明上，随行为改动一并更新；第一句单独读也要有用；类型签名已经说清的内容不再用文字重复。由 AST 生成的代码页（如静态 API Reference 或 Harness Map 的代码页）只投影源码声明，不另造平行规则。
- **Changelog（面向用户的版本变化）。** 以过去式记录单次变更做了什么，标明影响范围、完整 PR/Issue 链接，以及破坏性变更的迁移步骤。Changelog 绝不记录设计理由、被否决的备选方案，也不描写会随代码演进而过时的仓库现状。
- **RFC（跨实现长期约束与不变量）。** 记录跨 API 或跨实现共同遵守的规则、长期取舍和具名不变量（[PRFC-0022](./PRFC-0022-rfc-invariant.zh.md#guide-level-explanation)）。RFC 保持稳定且独立于具体实现：绝不写排期计划、绝不整段照抄源码接口、绝不链接源码 permalink。只有当独立实现需要就通信细节达成互通，且协议细节有独立演进节奏时，才单独编写协议规范（例如 RFC 要求重连不得重复执行命令，通信协议规范定义双方如何标识重试）。受影响的 Reference 条目引用对应 RFC 或规范的版本与条款，并说明对调用者的后果，不复制规范原文。
- **Decision Trajectory（决策因果轨迹）。** 记录一项决定为何从初版演变为最终方案，形态为带因果边的有序记录或事件 DAG，涵盖**问题**、**反例**、**反驳**、**纠偏**、**取舍**与**重议条件**。其载体为 PR 讨论、细粒度提交历史，或锚定到提交与 PR 的结构化决策轨迹账本。设计提案不等于已发布可用，单次测试通过只代表观察到一个样本而非契约承诺；若已发布版本违背契约，应标明偏差及安全规避办法，再修复实现或显式修订契约。
- **Analyzer（实时结构事实）。** 直接从编译器 AST 与类型图确定性计算架构和边界视图（`source -> Domain IR -> verified view`）。它拥有全部实时结构事实：依赖边、接口实现、DI 装配、守卫与中间件链、状态或 I/O 归属，以及边界违规项。

### 2. 跨节点跳转拓扑

四个节点构成一张可遍历的上下文图，每条边都依赖客观、可机检的锚点：

```text
  [RFC]  <--- 引用版本与具名不变量 ---  [Reference]
    ^                                    ^     |
    | 核验绑定与                    @open|     | git blame（提交 SHA）
    | 不变量漂移                 符号锚点|     v
    v                                    |   [Commit -> squash PR 号]
[Analyzer] --- source -> Domain IR ---> [源码]   |
                                                 v
  [Changelog] --- 完整 PR 链接 ----------> [Decision Trajectory]
```

跨节点跳转遵守以下规则：

1. **Reference / 源码 -> Decision Trajectory。** 已合并的改动在合并提交或 squash 提交标题中保留 PR 号（或通过决策轨迹索引将提交关联到 PR）。从任意 Reference 条目或源码声明出发，对源声明执行 `git blame` 找到提交，读取 PR 号并打开对应 PR 或关联的决策轨迹 DAG，即可查看细粒度提交、反例与反驳。面对尚未合并的 PR，直接读取其开放 PR 描述、分支提交与草稿轨迹。
2. **Changelog -> Decision Trajectory。** 每条 Changelog 必须用完整 URL 链接对应 PR（禁用裸 `#N`）。Changelog 不写理由，Agent 若需追查某条发布变更的成因，直接沿该 PR 链接进入 Decision Trajectory。
3. **Reference -> RFC。** 当调用契约受跨实现约束支配时，Reference 引用对应 RFC 及具名不变量，不重复抄写约束。
4. **Analyzer -> 源码、Reference 与 Decision Trajectory。** Analyzer 投影中的每个节点都绑定真实编译器符号与文件位置（如交互式 `@open` 下钻链接或符号坐标）。从投影里的任意连线或 `@unexpected` 违规项出发，Agent 可下钻到源声明，查看其 Reference 契约，再经 `git blame` 进入 Decision Trajectory 或 RFC，判断该边是有意豁免还是真实缺陷。
5. **RFC -> Analyzer。** RFC 声明的长期架构约束可绑定到 Analyzer 校验规则上，使实现漂移直接暴露为 `diag = diff` 或 `@unexpected`，避免暗中累积。
6. **RFC 链接卫生。** RFC 正文本身只链接兄弟 RFC 或永久外部规范；指向特定提交的 permalink 与源码锚点归 Reference、Changelog、Decision Trajectory 与 Analyzer 输出使用。

### 3. 面向 Agent 的检索协议

Agent 读完本 RFC 后，按问题类型选定入口节点，并只沿必要链路取齐上下文：

| Agent 面对的问题 | 首查入口节点 | 必须走的检索链路 | 停止条件 |
| --- | --- | --- | --- |
| 现行调用契约或失败恢复规则是什么？ | **Reference** | 读公开声明或代码页；仅当涉及跨 API 规则时再读所引用的 **RFC** 版本与条款。 | 调用方式与不可假定的前提已明确，无须翻查 PR 历史。 |
| 版本 X 改了什么、升级有什么破坏性变更？ | **Changelog** | 读该版本变更条目与兼容性章节；仅当需追查原因时沿完整 PR 链接进入 **Decision Trajectory**。 | 行为差异与迁移步骤已确认。 |
| 为什么否决方案 B，或修复 F 为何存在？ | **Decision Trajectory**（经 **Reference** / 源码 `git blame`） | 对声明执行 `git blame` -> 提交 SHA -> PR 号 -> Decision Trajectory（问题、反例、反驳、纠偏、重议条件）；若属跨实现约束，再读关联 **RFC** 的 `Rationale and alternatives`。 | 拿到具体反例、取舍理由与重议条件。 |
| 重写模块 M 时哪些性质绝不能破？ | **RFC** | 读对应 RFC 的 `## Invariants` 与 `## Reference-level explanation`；用 **Analyzer** 核对现行结构绑定，并结合 **Reference** 与可执行测试核对行为保证。 | 全部适用不变量已列出并与现行边界和契约对齐。 |
| 模块 M 有哪些真实依赖、守卫与边界异味？ | **Analyzer** | 运行 AST 分析器（`source -> Domain IR -> verified view`），检查连线与 `@unexpected` 项，经符号锚点下钻源声明，再结合 `git blame` -> **Decision Trajectory** 区分有意例外与缺陷。 | 每条有效连线与 `@unexpected` 异味均有 AST 事实支撑。 |
| 如何向开发者汇报 5 万行代码或大型跨模块 PR？ | **Analyzer** + **Decision Trajectory** | 对目标包运行 **Analyzer** 产出可分层下钻的结构投影（针对 PR 同时对 base 与 head 版本做范围限定在改动模块及相邻边界缝的结构 `diag = diff`），保留 `@unexpected` 异味，并附上解释边界变动原因的 **Decision Trajectory** / **RFC** 链接。 | 开发者获得可验证、可下钻的投影与因果链接，且无手写直觉表格替代结构事实。 |

**复合问题与线索中断处理。** 单个故障同时跨越多个问题（如版本升级回归）时，按顺序进入对应节点：先查 **Reference** 确认当前安全调用，再查 **Changelog** 核对版本差异，再入 **Decision Trajectory** 追查因果，最后核对 **RFC** 与 **Analyzer** 确认长期约束与现行边界。若机械格式化或重命名遮蔽了 `git blame`，先跨过机械提交（忽略空白或回溯父提交）并尝试 Changelog 中的 PR 链接等替代边，确认线索确实中断或外部轨迹账本不可达后，如实报告中断位置（提交 SHA 或缺失链接），**严禁臆造决策理由**。调用者仍必须能仅靠 Reference 及所引规范完成正确调用。

### 4. 分析器投影契约与无损上下文压缩

面向复杂代码库或大 PR 的结构压缩，Analyzer 必须满足五条硬规则：

1. **确定性 AST 管线（`source -> Domain IR -> verified view`）。** 直接从编译器语法树与符号类型解析器（如 TypeScript 的 `ts.Program` 或 Go 包类型检查）提取类型化中间模型。严禁在分析器里硬编码单模块叙述表或编造的流程函数；同一套领域提取器应能直接用于仓库中的兄弟库。
2. **可漂移检测（`diag = diff`）。** 改动 `src/`（删路由、改断 DI 绑定、新增跨层导入、加入 `export *`）必须确定性地改变渲染出的投影或诊断结果。源码改坏了视图却毫无变化的摘要一律无效。
3. **领域原语与删除过滤。** 提取目标领域的 2 至 4 个真实粘合原语（如 DI 绑定、HTTP 中间件与守卫链、状态与表归属、编译器 pass 管线）。架构视图中的每一行都必须表达从 AST 提取的**关系**，绝不做孤立的目录清单。将普通 CRUD getter/setter、纯转发 barrel 与被动 DTO 从高层视图中过滤，只保留在单文件下钻视图里。
4. **诚实台账覆盖（`@unexpected`）。** 真实存在的 AST 异味（未声明的跨库导入、循环依赖、`export *` 泄漏、无归属的 `process.env` 或绕过封装的直接 I/O、分层越界）必须留在台账（如 `LiterateLedger` 的 `@unexpected`）中公开可见。严禁为了把告警清零而强行认领、忽略或粉饰真实异味。
5. **分层下钻交付。** 以紧凑、可导航的投影形态交付给开发者（例如带 `@open` 跳转的交互式实时视图），先看高层拓扑，再按需下钻到具体声明与源码。当交互式查看器正在运行时，直接在其中打开投影，不要把原始文本贴进聊天导致下钻链接失效；当仅有纯文本通道（如 PR 评论或终端输出）可用时，原样输出 Analyzer 生成的投影或 `diag = diff`，不得手改摘要。

**尚未具备分析器时的处理。** 如果目标仓库或领域还没有现成 Analyzer，应先针对该领域的粘合原语编写或运行最小编译器 AST 提取器，并按下方双腿校验循环验证后再做架构总结。若当前任务内无法构建 AST 提取器，必须明示「尚无经核验的结构投影」，并直接把开发者指向少量核心源码入口文件，绝不靠直觉编造 Markdown 架构表。

**明确禁止用直觉表格替代分析器。** 向开发者呈现系统架构、模块装配、依赖边界或大型 PR 结构变化时，Agent **不得**靠读完源码后手写 Markdown 表格、人工挑拣的符号列表或自编伪代码流程贴进上下文来替代确定性 Analyzer 投影。具体禁止产出以下五类内容：

- **指标伪装成结构**（把文件数、行数或静态统计写进代码视图或充当架构表）；
- **扁平符号清单**（逗号拼接的导出名单，或没有依赖与控制流关系的孤立类/文件罗列）；
- **硬编码假流程**（Agent 手编的步骤说明，`src/` 改了也不会自动报错或变样）；
- **伪 UI 包装**（在查看器已有真实下钻跳转能力时，自己编造导航按钮或目录壳）；
- **粉饰过的台账**（藏起真实边界异味以换取表面整洁的摘要）。

简短文字或小表仅可用于陈述结论、对比设计方案或回答局部单 API 契约问题，且其中引用的每条结构判断都必须能回溯到经核验的 Analyzer 投影或权威 Reference/RFC，绝不基于 Agent 未经核验的源码通读。

**双腿校验循环。** 每当新编写或修改 Analyzer 提取器、或调整其领域原语时（无须对已验证提取器的常规重跑重复审查），必须用以下两条腿消除作者的「知识诅咒」盲区：

1. **分析器源码真实性审查。** 审查分析器代码本身，确认其真正从编译器 AST 提取 `Domain IR`、不含硬编码单模块叙述表，且未吞掉 `@unexpected` 异味。
2. **零源码盲读测试。** 只把渲染后的投影交给完全看不到源码的独立审查者（如全新子 Agent 会话或人类评审者），并同时提供两个版本：**去注释版**（机械去除渲染结果中的注释，检验投影结构本身是否承载了架构）与**完整版**（检验注释是否仅补充极少量意图，而非弥补空洞结构）。要求盲读者仅凭投影还原入口、接口与实现连线、守卫包裹关系、控制流及前两大架构风险，凡无法从结构读出的一律标为 `UNKNOWN`。任何 `UNKNOWN`、错连或被指出的伪代码噪声，都属于 `Domain IR` 或原语选择缺陷，必须回改分析器后重测。迭代上限为三轮；若第三轮盲读仍未通过，停止交付并与维护者重新审视领域原语。

### 5. 隐私边界与历史留存

决策轨迹必须兼顾可读性与公开边界：

- 凡后来者或 Agent 很可能重新踩进的被否决方案，都在 Decision Trajectory 里留下**反例**、**当时决定**与**重议条件**；现有 PR 讨论里的几句话或一条紧凑因果事件即可。
- 公开节点与私有运行数据严格隔离。RFC、Reference、Changelog、公开 PR 描述与公开决策轨迹中，严禁出现原始 Agent 对话记录、本地文件路径、内部主机名、私有链接、会话 UUID 或密钥凭据。
- 不改变调用契约与共享设计的重构，无须改动 Reference 或 RFC。共享设计变更与实现 PR 分开提交，已有 RFC 覆盖时直接修订原文档。

## Invariants
[invariants]: #invariants

### 调用者不读决策历史也能行动

> 即使决策轨迹消失，调用者仍必须能依据 Reference 及其引用的规范，选出受支持的做法。

这条性质把调用可用性严格绑定在 Reference 及其引用的规范上。PR 或因果账本可以记录故障如何被发现，但如果只有历史记录里写了如何恢复或哪些调用安全，契约就不完整。破坏这条不变量，会迫使每个调用者与 Agent 在写常规代码前都得先翻查 git 历史。

### 每条规则只有一个权威定义源

> 在给定范围与版本内，每条行为规则或架构规则在 Agent 上下文网络中只有一个权威节点，其他节点只能链接引用，不得复制原文。

单 API 契约归 Reference，面向用户的版本差异归 Changelog，跨实现约束归 RFC（或所引协议规范），因果理由归 Decision Trajectory，实时结构归 Analyzer。跨节点复制规则必然随代码演进产生静默分歧。

### 结构投影必须可复现且可证伪

> 凡作为结构事实呈现给开发者的架构摘要，都必须由编译器语法树确定性计算得出，保证源码变化即触发视图变化且无归属边界违规持续可见，绝不以 Agent 的直觉表格或手写摘要替代。

Agent 手写的 Markdown 表格无法检测漂移（`diag = diff`），也会掩盖知识诅咒带来的盲区。强制要求确定性 AST 投影与诚实的 `@unexpected` 暴露，才能保证压缩后的上下文既无损又可证伪，开发者可以放心据此决策。

### 公开上下文排除原始对话与密钥

> Agent 上下文网络中的任何公开节点，都不得包含私有原始 Agent 对话记录、私有运行输入或凭据。

公开的 RFC、Reference、Changelog、PR 描述与公开决策轨迹，只记录提炼后的契约、长期约束与脱敏后的因果摘要。突破这条边界既会泄露隐私，也会让未经整理的过程噪声淹没决策信号。

## Drawbacks
[drawbacks]: #drawbacks

- **分析器编写成本。** 相比让 Agent 在对话里随手写一张 Markdown 总结表，编写并维护基于编译器 AST 的领域提取器需要前期工程投入。
- **历史线索仍可能中断。** 后续机械重构或格式化可能遮蔽 `git blame` 与 squash 线索，未来的维护者偶有需要重新摸索局部取舍的时候。若重新摸索的代价是破坏另一个实现，该约束就应升格写入 RFC。
- **四面协同需要纪律。** 贡献者与 Agent 都必须克制惯性：不在 Changelog 里写设计理由、不往 Reference 里抄整份规范、也不在缺少 Analyzer 视图时用直觉表格糊弄过去。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **为何从三节点升级为四节点？** 只有 Reference、RFC 与 Decision Trajectory 时，代码此刻的真实结构没有归属。无论是 Reference 还是 RFC，都无法低成本回答「5 万行代码里现在到底是谁依赖谁、谁绕过了守卫」。引入 **Analyzer** 作为第四节点，用确定性 AST 投影补齐实时结构真相；同时将 **Changelog** 与 **Reference** 并列在同一现行/发布面下，把「版本 V 改了什么」与「版本 R 的现行契约」清晰分开，避免文档分类无限膨胀。
- **为何不直接让 Agent 用 Markdown 表格总结架构？** 手写表格看似省事，但下次提交就会静默过时，还会藏住 Agent 脑补跳过的边界异味。强制使用编译器 AST 投影，是用一次性提取成本换取可复现、可证伪的上下文压缩。
- **为何不给每个 API 单写一份规范？** 平行规范会与 Reference 重复并制造冲突。只有当被否决方案的对比能解释一条长期约束时，才把对比留在 RFC；在 Reference 中直接写「遇到该失败不要重试」，不写「我们曾讨论过重试」。
- **为何不直接把完整 Agent 对话当作决策轨迹？** 原始对话混杂私有输入、试错废话与过时的工具输出。提炼后的因果轨迹（问题、反例、反驳、纠偏、取舍、重议条件）以极小上下文开销保留核心决策信号，并守住隐私边界。
- **维持现状的代价。** Agent 继续消耗大量上下文窗口通读源码并输出不可验证的表格，调用者继续翻找 PR 评论猜测恢复规则，维护者继续反复重议早已定案的取舍。

## Prior art
[prior-art]: #prior-art

- [PRFC-0022](./PRFC-0022-rfc-invariant.zh.md#guide-level-explanation) 在 RFC 中定义具名、可引用的不变量，供后续设计、实现与分析器按名称核验长期性质。
- Architecture Decision Records（ADR）记录某一时刻的设计选择与权衡，但扁平 ADR 列表常把长期不变量与已过时的局部讨论混在一起；将 RFC 不变量与因果 Decision Trajectory 分开，可把「至今必须成立的约束」与「当时改变想法的过程」拆清。
- 基于编译器的文档与验证工具（如 TypeScript AST API 提取器、Twoslash 可执行校验样例，以及 VIL 的声明式 AST 投影与 `LiterateLedger`）已经证明，直接从语法树计算结构视图能有效阻止文档漂移。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 一份 Reference 同时覆盖多个受支持版本时，如何在不复制整条契约的前提下标明某项保证在不同版本间的差异？
- 跨多语言（TypeScript、Go、Rust）将 RFC 具名不变量直接绑定到 Analyzer 校验时，应采用何种最小机读元数据格式，使不变量漂移能在 CI 中自动失败？
- 本 RFC 明确不涉及：决策轨迹账本的具体存储后端或界面托管形态，也不限定单一分析器语法或编程语言。

## Future possibilities
[future-possibilities]: #future-possibilities

- 生成的 Reference 条目与 Harness Map 代码页可附带锚定版本的源声明链接，让 Agent 直接从公开符号跳到 `git blame` 与 Decision Trajectory，无须另行维护索引。
- 自动化 PR 审查管线可在 PR 描述旁附带 Analyzer 结构差异（`diag = diff` 与新增的 `@unexpected` 项），让人类评审者先看经核验的边界变化。
- 多仓库上下文图可沿同一套四节点契约，把伴生包与插件的 RFC 不变量、AST 投影与因果轨迹串联起来。

---

## Changes

### v1.0.0

- 定义四节点 Agent 上下文网络（RFC、Reference 与 Changelog、Decision Trajectory、Analyzer）、跨节点跳转规则、面向 Agent 的检索与无损压缩协议，以及禁止用直觉 Markdown 架构表替代编译器 AST 投影的约束。

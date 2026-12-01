# PRFC-0043 会话内可选无损模型切换

[English](PRFC-0043-lossless-model-switch.md)

- Feature Name: `lossless-model-switch`
- Start Date: 2026-11-30
- 相关：[PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md)「按模型自动推导的压缩阈值」（[Prism-Shadow/penguin-harness#2001](https://github.com/Prism-Shadow/penguin-harness/pull/2001)）

## Summary
[summary]: #summary

本 RFC 将会话内模型切换与强制上下文压缩解耦。

它新增显式的 `mode` 选项，支持 `"auto"`、`"preserve"` 与 `"compact"`，缺省为 `"auto"`。

该选项覆盖核心 Session SDK、`POST /api/sessions/:sessionId/switch-model`、CLI `/switch-model` 与 Web App 模型选择器。

在 `"preserve"` 下，切换直接向当前开启的 Trace 分片追加 `session_update`，不跑摘要也不轮转分片文件。

Session 在磁盘上原样保留已提交的 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 历史，并在内存中为 MMSP 投影净化异源推理记录、签名、工具调用标识符与媒体记录。

## Motivation
[motivation]: #motivation

当前的模型切换机制在活跃会话中带来三个问题。

### 强制压缩在任务中途抹掉精确代码上下文

目前只要当前上下文跑过至少一轮对话，运行中 Session 的 `switchModel` 总会先关闭当前上下文，在可达模型上生成摘要或退化为移交提示。

开发者常先用快模型读源码并跑测试。

遇到复杂设计问题时切到强推理模型问一轮，再切回快模型改代码。

每次切换都强制压缩，会把原始工具输出替换成概括性摘要。

精确行号、文件差异与报错堆栈随之丢失，新模型不得不重读磁盘文件。

### 每次切换都要多付延迟、额外 Token 并丢失前缀缓存

发出下一句提问前，用户必须先等待旧模型跑完一整轮摘要并为此付费。

哪怕 200K 上下文窗口只用了 15K Token，这笔开销也无法跳过。

从模型 A 切到模型 B 问一轮再切回模型 A，先前历史早已被换成摘要。

模型 A 在切换前建立的提示词前缀缓存就此失效，无法复用。

### 凭据失效的滞留会话在切换时丢失可读历史

当当前模型的 API 密钥失效，或该模型配置项已被移出配置时，旧模型无法生成压缩摘要。

目前切走模型会退化到上下文移交，从活跃内存中丢弃此前全部已提交轮次。

新分片开头只留下一条带旧文件路径的 `[model_switch_from]` 提示（及未发出的用户纯文本）。

哪怕旧轮次装得进目标窗口，目标模型也只能手动读取原始 JSONL 文件来恢复背景。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **切换模式**：控制会话内模型切换如何处理活跃上下文的策略，取值为 `"auto"`、`"preserve"` 或 `"compact"`。

- **无损切换**：即 `"preserve"` 模式，在当前开启的 Trace 分片内原地换模型，完整保留每轮已提交记录。

- **压缩切换**：即 `"compact"` 模式，先生成摘要或写入移交说明，再轮转到新的 Trace 分片。

- **每轮的来源模型**：由分片开头 `session_meta` 与后续 `session_update` 按顺序确定的每轮已提交请求区间的来源模型身份（`provider`、`model_id` 及其解析后的协议连接）。

- **线端投影**：把历史注入目标模型客户端前，在内存中只读适配已提交 Trace 记录与待结转输入的转换步骤。

### 三种模式的行为

- **`"auto"`**：缺省模式。只要目标客户端支持注入历史且估算的目标上下文 Token 低于目标模型的[压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)，就自动选用 `"preserve"`。

  当估算的上下文 Token 达到或超过该阈值（或客户端不支持注入历史）时，`"auto"` 自动回退为 `"compact"`。

- **`"preserve"`**：立即执行原地无损切换，不向旧模型发起任何请求。

  若估算的上下文 Token 已达到或超过目标阈值，则在提交任何切换事件前直接以 `409 context_exceeds_target` 拒绝。

- **`"compact"`**：当调用方显式指定，或需整理超长对话时，执行既有的摘要压缩（或移交）与分片轮转流程。

### 典型工作流示例

#### 从快速探索模型切到深度推理模型再切回

假设用户用模型 A 读取三个模块并运行失败测试，占用 18K Token。

用户在会话工具栏选择具备 200K 窗口的模型 B。

在 `"auto"` 下，18K 远低于模型 B 的压缩阈值，Session 直接无损切换。

`session_update` 追加到当前分片，不弹确认框也不跑摘要，切换立即完成。

模型 B 直接读取精确行号与测试报错，给出分析后切回模型 A 改代码。

分片前部由模型 A 生成的轮次逐字节未变，在工具与设置不变时保留了模型 A 前序请求前缀的上游缓存复用条件。

#### 无损恢复凭据失效的滞留会话

假设供应商 X 上的 Session 因密钥返回 `401` 错误而停在任务中途。

用户在工具栏改选供应商 Y 下已配置好的模型。

过去因供应商 X 无法生成摘要，切换会丢掉历史，只留 `[model_switch_from]` 路径提示。

现在 `"auto"` 在触碰供应商 X 之前先对比估算 Token 与供应商 Y 的阈值。

只要历史装得下，`"auto"` 即命中 `"preserve"` 直接切到供应商 Y，不向失效的供应商 X 发任何请求。

#### 切往窗口更小的本地模型

假设当前会话累积了 90K Token，用户切往本地 32K 模型。

该目标模型的自动压缩阈值为 24,576 Token。

在 Web App 中，选择器发现 90K 超出 24,576，先弹出压缩确认框，确认后发送 `mode: "compact"`。

若调用方显式传入 `mode: "preserve"`，服务端在提交任何模型变更前直接以 `409 context_exceeds_target` 拒绝。

### Web App 与 CLI 交互体验

在 Web App 模型选择器中，零轮次或估算 Token 低于目标阈值时点击目标模型会直接发送 `mode: "preserve"` 切换，不弹确认框；若并发轮次使上下文超限且服务端返回 `409 context_exceeds_target`，界面再提示确认执行 `"compact"`。

当活跃上下文已有已提交轮次且满足 `"preserve"` 时，选择器同时提供显式的「压缩并切换」次要操作（`mode: "compact"`）。

提示「将先压缩上下文」的确认框仅在实际会执行 `"compact"` 时才弹出。

在 `penguin chat` 中，`/switch-model <provider> <model_id>` 缺省为 `"auto"`，并支持互斥的 `--preserve` 与 `--compact`。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### SDK 契约与上下文预算判定

核心 Session 的 `switchModel` 参数在目标 `provider`、`modelId`、取消信号与审批回调之外，新增可选 `mode`（`"auto"` | `"preserve"` | `"compact"`，缺省为 `"auto"`）。

模型切换拒绝码新增 `"context_exceeds_target"`；当 `"preserve"` 达到或超出目标预算时，在提交任何切换事件前由 `ModelSwitchRefusedError` 抛出（不支持注入历史的自定义 SDK `LLMInterface` 实现同样拒绝 `"preserve"`，并在 `"auto"` 下回退至 `"compact"`）。

目标预算遵循 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation) 为目标模型的 `[[models]]` 条目推导出的压缩阈值，与切换完成后 Agent 压缩检查读取的数值一致：

- 按长度压缩开启时，预算为目标模型的自动阈值；Agent 设了手动阈值时取手动阈值，上限为目标窗口减去该窗口的预留量。

- 按长度压缩关闭（`max_context_length <= 0`）且目标模型声明了可用上下文窗口时，上限取目标窗口减去输出安全余量与最小输出 Token 下限。

  达到或超出该上限时，`"preserve"` 以 `context_exceeds_target` 拒绝，而 `"auto"` 回退执行 `"compact"`（当摘要配置可用且旧模型可达时执行摘要压缩；当未配置压缩、`mode` 为 `"discard"` 或旧模型不可达时执行上下文移交）。

  若按长度压缩已关闭且目标未声明可用上下文窗口，则不设有限上限，`"auto"` 与 `"preserve"` 均选 `"preserve"`。

- 估算的目标上下文 Token 取最近一次有效上报的提示词/请求 Token 数与目标系统提示词、工具定义、投影后的已提交历史及待结转消息近似 Token 估算值中的较大者，既避免在中间模型折叠了图片或推理后切回原模型时低估体积，也在零已提交轮次但存在待发送输入时准确计入预算。

### 原地上下文替换与滞留会话控制流

尚未写出 Trace 文件的 Session（在对待发送输入完成预算检查后）直接在目标模型上重组初始上下文，不写任何磁盘记录。

刚完成压缩、新上下文尚未运行任何轮次时，`"auto"` 与 `"preserve"` 直接替换目标上下文而不重复压缩，同时保持既有的 `pendingTraceRotation` 与 `pendingSummary` 处于待触发状态，确保目标模型首轮请求照常开启新分片。

为切换模型加载 Session 时，即便会话标有滞留状态，Trace 恢复流程仍从磁盘载入完整的已提交历史。

当开启的上下文已有已提交轮次时，`switchModel` 先完成校验与投影预备，再执行提交：

1. `switchModel` 在触碰旧模型前先校验目标模型、构造目标投影上下文，并将估算目标 Token 与目标预算对比。

2. 一旦判定走 `"preserve"`，`switchModel` 跳过旧模型校验，绝不调用旧模型。

   历史装得进目标预算的滞留会话因此能保住全部轮次，避免退化为 `[model_switch_from]` 提示。

3. 仅当 `"auto"` 回退至 `"compact"` 或显式指定 `mode` 为 `"compact"` 时，才尝试在旧模型上执行摘要压缩（若旧模型配置或凭据已知失效，则在不调用旧模型的前提下写入移交闭合记录）。

4. 走 `"preserve"` 时，核心上下文引擎在内存中跨多次切换保留规范的已提交消息轮次（仅在压缩时清空），使后续每次切换都从完整的规范历史重新投影，而非从已被裁剪的中间客户端视图二次转换。

5. 上下文组装保留当前开启分片冻结的提示词快照（`AGENTS.md`、Memory、Skills 与 `{{DATE}}`），仅按当前目标模型同步更新 `# Environment` 中的 `Provider` 与 `Model ID` 行。

   这既让模型 B 获得真实的自身运行身份，又能在切回模型 A 时确定性还原模型 A 最初的系统提示词字节序列。

6. 上下文引擎对已提交历史与待结转输入（含工具配对补齐占位项）统一执行线端投影，并在改动内存态 Session 前完成目标 LLM 客户端的校验与历史注入。

7. 投影成功后，`switchModel` 向当前活跃 Trace 分片追加指明目标 `provider` 与 `model_id` 的 `session_update` 作为持久化提交点（在挂载了 Trace 写入器时），随后原子切换活跃 LLM 客户端、环境绑定与 Session 模型元数据（工具 Schema 变化时发出 `tool_list_ready`），保留轮次计数并向外推送 `session_update`。

### 零新增 AMSP 记录类型与 Trace 恢复重放

持久化 Trace 文件与 `/api/amsp/v1` 会话事件流不新增任何 AMSP 记录类型或 `model_msg` 字段。

`switchModel` 直接向当前 Trace 分片追加 `session_update` 而不提前新建空分片文件，并将 `session_update` 的重放语义细化为：仅在伴随闭合压缩区间时关闭上下文，否则在原分片内原地推进当前模型：

1. **所有关闭上下文的切换均在 `session_update` 前写入闭合压缩事件对。** 旧模型可达时的 `"compact"` 在 `session_update` 前写入 `compaction_begin` 与完成的 `compaction_end`。

   无法生成摘要的切换移交在 `session_update` 前写入带准确 `error_code`（远程鉴权失败记 `"auth"`，本地模型/凭据缺失或未启用摘要记 `"unavailable"`）的已完成 `summarize` 压缩事件对，使重放确定性重建移交开场提示；显式 `mode: "discard"` 压缩继续写入已完成的 `discard` 事件对并开启空上下文。

2. **未伴随压缩的 `session_update` 原地推进模型。** 在 Trace 重放中，不带闭合压缩事件对的 `session_update` 保持已提交历史与轮次计数开启，按顺序推进当前生效的 `(provider, model_id)`（无论切换后尚未发出请求、连续多次切换，还是切换后已写入新请求，`resumeSession` 始终选用最新 `session_update` 指定的模型，而非退回分片头部的 `session_meta`）。

   对于 PRFC-0043 之前遗留在磁盘上、末尾仅带裸 `session_update` 的存量分片，若已提交轮次装得进目标模型的可用上下文上限则直接无损重放，超出上限时回退为 `[model_switch_from]` 移交闭合。

3. **上下文统计、计费分析与会话分叉同步跟踪分片内的 `session_update` 时间线。** 上下文构成读取器仅在存在闭合压缩区间时将分片标为已关闭。

   Trace 分页读取、逐次调用计费与会话分叉读取器按 `session_meta` 及最近一条前序 `session_update` 归属每个已提交请求区间与分叉目标模型，并在历史模型已移出配置时平顺降级。

### 来源模型跟踪与跨供应商线端投影

AMSP 的 `thinking` 记录携带可读 `thinking` 文本与存放密码学签名或加密的推理元数据的可选 `fidelity`，而 `inline_thinking` 记录携带二进制或不透明脱敏推理载荷与可选 `fidelity`。

`text`、`inline_data` 与 `tool_call` 记录同样带有可选 `fidelity`，用于保存阶段标记与思维签名。

LLM 客户端历史边界只接收 `model_msg` 记录（`session_meta` 与 `session_update` 不会进入其中），且核心引擎绝不硬编码模型或厂商名称。

内存态执行与 Trace 重放在规范已提交历史旁，按已提交的主会话请求区间（`request_begin` 至已完成的 `request_end`）在轮次信封表中记录来源身份（`provider`、`model_id` 与解析后的协议端点），不受非原地克隆影响；中断或未提交轮次的半截推理绝不跨异源模型转发。

向目标 LLM 客户端注入前，线端投影在不改动磁盘 Trace 的前提下统一转换规范已提交历史与待结转输入：

- **来源模型/连接与目标一致（且满足前缀前提）**：当来源 `(provider, model_id)` 及解析后的协议端点与目标一致，且满足适配器前缀前提（如保留思维签名所需的工具与系统提示词前缀未变）时，原生 `thinking`、`inline_thinking`、`tool_call_id` 与 `fidelity` 交由 MMSP 处理；若同一模型上前序前缀已变导致原生签名失效，投影自动回退剥离不透明签名与推理项。

- **异源模型或协议连接**：异源 `fidelity` 与异源推理记录无法跨模型或跨协议安全复用：

  - 异源 `thinking` 与异源 `inline_thinking` 记录从投影消息列表中省略。

  - 已提交的 `text`、`tool_call` 与受支持的 `inline_data` 记录原位保留，仅剥离异源 `fidelity`。

  - 若省略异源推理或不受支持项后，整轮已提交的 assistant 消息不再包含任何可序列化的内容项（无非空 `text`、`tool_call` 或受支持的 `inline_data`），投影合成一条最小非空占位 assistant `text` 记录，保持角色交替与工具语法合法。

  - 每一对 `tool_call` 与 `tool_call_output`（涵盖已提交历史、待结转输入与中断补齐占位项）共用同一张确定性、无碰撞的单射 ID 映射表：对按 ID 配对的目标，将不兼容或带 `#n` 消歧后缀的异源 ID 映射为互不冲突的合法标识符；对按名称配对的目标，照常还原工具函数名，而磁盘 Trace 上的原始标识符逐字节不变。

### 切往非视觉或媒体受限模型的投影

从视觉或多模态模型无损切往无法序列化历史图片或内联媒体的目标模型时，前序轮次或待结转输入中可能带有媒体记录。

磁盘上的 Trace 分片原样保留所有 `image_url`、`inline_data` 与 `tool_call_output.images` 供日后切回时使用（外部 HTTP 图片链接仍受远端可达性影响，而内嵌 `inline_data` 与 data URL 保持自包含）。

向目标 LLM 客户端注入前，线端投影在内存中非破坏性地折叠不受支持的历史及待结转媒体记录，不改动已提交的 Trace 记录：

历史 `image_url` 与不受支持的 `inline_data` 原位映射为确定性纯文本说明；`tool_call_output` 剥离 `images`，在其 `output` 为空时补入纯文本说明，并保留映射后的 `tool_call_id`。

切换后新收到的图片输入，照常走更新后的图片折叠与视觉描述器流程。

### HTTP 接口、服务端运行时、Web App 与 CLI

- **HTTP 路由**：`POST /api/sessions/:sessionId/switch-model` 接收可选 `mode?: "auto" | "preserve" | "compact"`（缺省为 `"auto"`；非法 `mode` 返回 HTTP `400`，切往当前已生效的同一模型按幂等空操作返回）。

- **拒绝状态码**：同步抛出的 `"context_exceeds_target"` `ModelSwitchRefusedError` 映射为 HTTP `409`（错误码 `"context_exceeds_target"`），并在 CLI 中输出平实的拒绝说明。

- **服务端会话管理器**：走 `"preserve"` 时，服务端提交 `session_update`、更新会话记录并清除滞留标记，绝不发出 `"compacting"` 状态。

  当 `whenIdle: true` 在运行中会话后排队切换（返回 `HTTP 202`）时，服务端先校验 `mode` 与目标模型，待当前运行结束后再评估上下文预算；若排队的 `"preserve"` 切换届时超出目标预算，切换直接取消而不执行压缩，向会话通道推送延迟拒绝通知，并将 Session 留在原模型上。

- **Web App**：零轮次、刚完成压缩及估算未超限的选择器点击直接发送 `mode: "preserve"` 而不弹确认框，同时保留显式的「压缩并切换」（`mode: "compact"`）次要操作；若 `mode: "preserve"` 返回 `409 context_exceeds_target`，界面再弹窗确认是否执行 `"compact"`。

- **CLI**：`/switch-model` 解析互斥的 `--preserve` 与 `--compact` 参数，并在命令帮助中说明三种模式。

## Invariants
[invariants]: #invariants

### 无损切换不改动既有记录

> 无论一段开启的上下文内发生多少次[无损切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)，该 Trace 分片上已写入的每一轮 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 记录都逐字节保持原样。

为目标模型适配历史格式的工作严格限定在[线端投影](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)阶段完成，绝不改写或裁剪磁盘记录。

分片开头元数据与模型更新事件界定[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)，工具输出、工具调用 ID、媒体记录与原始签名均原样留存。

一旦切换改动磁盘记录，审计可追溯性就会受损，切回原模型时也无法找回原有签名与内嵌媒体数据。

### 重放与内存上下文跨模型更新等价

> 无论会话在内存中继续运行还是重启后从 Trace 分片恢复，已提交且未经压缩的[无损切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)都会得到相同的当前模型、规范已提交历史与[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)。

关闭分片上下文的唯一标志是已完成的压缩区间，已提交且未伴随压缩的 `session_update` 只在开启分片内原地推进当前模型。

内存态执行与恢复重放均按已提交请求区间跟踪每轮的来源模型，并将整段规范分片历史投影到最新的当前模型。

若缺少这一等价性，无损切换后一旦重启服务，恢复流程就会退回分片头部模型或静默丢弃内存会话原本保有的历史。

### 异源模型签名不跨模型边界发送

> 每当[线端投影](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)为目标模型准备历史时，[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)或前缀兼容条件与目标不匹配的不透明保真数据与推理记录绝不原样发往目标供应商。

密码学思维签名、二进制或加密推理载荷与供应商阶段标记仅对生成它们的那个模型连接与前缀条件有效。

线端投影省略不兼容推理记录、剥离异源保真数据，并在历史与待结转输入间单射归一化不兼容的工具调用 ID，同时完整保留 assistant 正文与 1 对 1 工具调用配对。

跨模型边界发送不兼容签名或发生碰撞的调用标识符，会触发确定性的序列化失败或上游校验拒绝。

## Drawbacks
[drawbacks]: #drawbacks

单个 Trace 分片在经过无损切换后可能包含由多个模型生成的轮次。

原先只读一次分片开头 `session_meta` 的读取逻辑，在按轮归属模型、分叉会话与解析当前模型时必须一并跟踪 `session_update` 记录。

从模型 A 切到模型 B 的首轮请求在模型 B 侧仍是一次冷缓存写入；切回模型 A 后，也只能在工具、思考设置与供应商缓存有效期允许时复用到模型 B 发言之前的那段前缀。

切换前的预算判断依赖已上报用量与投影后的字符/媒体启发式估算，而非目标专属分词器；常规场景下由 2,048 至 32,768 Token 的压缩预留量吸收分词差异。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### 采用三种显式模式并以 `"auto"` 为缺省值

缺省采用 `"auto"` 省去了日常切换的摘要等待、额外开销与细节丢失，同时防止小窗口目标溢出（省略 `mode` 的调用方在预算允许时会将投影后的前序轮次发往目标模型，而 `"compact"` 则先做摘要）。

保留 `"compact"` 让用户可在长对话臃肿时主动压缩后再切换。

提供 `"preserve"` 则通过 `409 context_exceeds_target` 为 SDK、Web 与 API 调用方提供明确的快速失败拒绝，避免未经确认的压缩。

### 省略异源推理记录，而非包裹 `<thinking>` 标签混入可见回复

一种备选方案是把非空异源 `thinking` 文本包进 `<thinking>…</thinking>` 标签，转换成普通 assistant `text` 记录。

把字面 `<thinking>` 标签混入可见 assistant 正文，会诱导目标模型在面向用户的正常回复里模仿输出裸 `<thinking>` 标签。

未经验签的异源草稿推理还会白占上下文 Token，并与把 `<think>`、`</think>` 当作特殊控制词元且聊天模板会剥离历史推理的模型家族冲突。

直接省略异源 `thinking` 与 `inline_thinking` 记录，仅在整轮 assistant 消息不再剩余任何可序列化内容项时填入最小占位文本，既避免了提示词污染，也保持角色交替合法。

### 让 `"preserve"` 留在原 Trace 分片内，而非轮转分片

若在 `"preserve"` 上轮转分片，就必须要么把前序轮次复制进新分片，要么跨多个分片拼接重放。

把前序轮次复制进新分片会在磁盘上产生重复记录并污染搜索，而跨分片拼接重放则会打破单个开启分片承载完整活跃上下文的 Trace 规则。

让 `"preserve"` 留在当前分片内，以零重复记录保住了这一单分片结构。

### 复用 `session_update`，而非新增 AMSP 记录

新增专用切换事件或在每条 `model_msg` 上写入模型字段，都会不必要地扩张持久化 Trace 记录词汇表。

所有关闭上下文的切换均在 `session_update` 前写入已完成的 `compaction_end`，而 `"preserve"` 只写 `session_update`，既有记录类型已够用。

### 不做此事的代价

每次中途换模型都会继续抹掉源码细节、多花摘要费用、击穿前缀缓存，并让过期密钥会话丢失可读历史。

## Prior art
[prior-art]: #prior-art

`pi-mono` 在统一消息列表上支持跨 Anthropic、OpenAI 与 Gemini 的会话内模型切换，仅在匹配同模型时保留原生思维签名，跨模型时转换或剥离异源推理并保持工具调用配对匹配。

Codex CLI 与 OpenCode 同样在活跃历史上原地切模型（同时保留手动 `/compact` 命令及临近窗口上限时的自动压缩）。

MMSP 将可移植的 `UniMessage` 项与不透明 `fidelity` 映射分离，在 LLM 客户端层提供了清晰的线端投影边界。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **同供应商同系列模型的签名兼容**：为保证核心引擎不含供应商规则，核心层按 `(provider, model_id)` 与连接精确一致判定。

  后续是否由 MMSP 在适配器层提供同系列兼容判断，可独立演进且不改 Trace 格式。

- **「压缩并切换」次要入口布局**：该次要操作在模型选择器中的具体摆放位置，留待界面实现阶段定稿。

## Future possibilities
[future-possibilities]: #future-possibilities

- **单轮临时问诊其他模型**：工作流可基于完整上下文向第二模型提问一轮，随后自动切回主模型。

- **切换前预览目标窗口占用**：模型选择器可在候选小窗口模型旁直接显示预估上下文占用比例。

---

## Changes

### v1.0.0

- 原生于本仓库的初始草案。

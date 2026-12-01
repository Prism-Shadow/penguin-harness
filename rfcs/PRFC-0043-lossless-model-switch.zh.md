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

Session 在磁盘上原样保留已提交的 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 历史，并在内存中为 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 投影净化异源推理记录、签名、工具调用标识符与图片。

## Motivation
[motivation]: #motivation

当前的模型切换机制在活跃会话中带来三个问题。

### 强制压缩在任务中途抹掉精确代码上下文

目前只要当前上下文跑过至少一轮对话，运行中 Session 的 `switchModel` 总会先压缩整段对话。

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

当当前模型的 API 密钥过期或移出配置时，旧模型无法生成压缩摘要。

目前切走模型会退化到上下文移交，丢弃内存中的全部轮次。

新分片开头只留下一条带旧文件路径的 `[model_switch_from]` 提示。

哪怕旧轮次装得进目标窗口，目标模型也只能手动读取原始 JSONL 文件来恢复背景。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **切换模式**：控制会话内模型切换如何处理活跃上下文的策略，取值为 `"auto"`、`"preserve"` 或 `"compact"`。

- **无损切换**：即 `"preserve"` 模式，在当前开启的 Trace 分片内原地换模型，完整保留每轮已提交记录。

- **压缩切换**：即 `"compact"` 模式，先生成摘要或写入移交说明，再轮转到新的 Trace 分片。

- **每轮的来源模型**：由分片开头 `session_meta` 与后续 `session_update` 按顺序确定的每轮来源 `provider` 与 `model_id`。

- **线端投影**：把历史注入目标模型客户端前，在内存中只读适配已提交记录的转换步骤。

### 三种模式的行为

- **`"auto"`**：缺省模式。只要估算的上下文 Token 低于目标模型的[压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)，就自动选用 `"preserve"`。

  当估算的上下文 Token 达到或超过该阈值时，`"auto"` 自动回退为 `"compact"`。

- **`"preserve"`**：立即执行原地无损切换，不向旧模型发起任何请求。

  若估算的上下文 Token 已达到或超过目标阈值，则在发出事件前直接以 `409 context_exceeds_target` 拒绝。

- **`"compact"`**：当调用方显式指定，或需整理超长对话时，执行既有的摘要压缩与分片轮转流程。

### 典型工作流示例

#### 从快速探索模型切到深度推理模型再切回

假设用户用模型 A 读取三个模块并运行失败测试，占用 18K Token。

用户在会话工具栏选择具备 200K 窗口的模型 B。

在 `"auto"` 下，18K 远低于模型 B 的压缩阈值，Session 直接无损切换。

`session_update` 追加到当前分片，不弹确认框也不跑摘要，切换立即完成。

模型 B 直接读取精确行号与测试报错，给出分析后切回模型 A 改代码。

分片前部由模型 A 生成的轮次逐字节未变，模型 A 仍能复用模型 B 发言前的缓存前缀。

#### 无损恢复凭据失效的滞留会话

假设供应商 X 上的 Session 因密钥返回 `401` 错误而停在任务中途。

用户在工具栏改选供应商 Y 下已配置好的模型。

过去因供应商 X 无法生成摘要，切换会丢掉历史，只留 `[model_switch_from]` 路径提示。

现在 `"auto"` 先对比估算 Token 与供应商 Y 的阈值，全程不触碰供应商 X。

只要历史装得下，`"preserve"` 就直接切到供应商 Y，不向失效的供应商 X 发任何请求。

#### 切往窗口更小的本地模型

假设当前会话累积了 90K Token，用户切往本地 32K 模型。

该目标模型的自动压缩阈值为 24,576 Token。

在 `"auto"` 下，Web App 发现 90K 超出 24,576，先弹出压缩确认框，确认后执行 `"compact"`。

若调用方显式传入 `mode: "preserve"`，服务端在写盘前直接以 `409 context_exceeds_target` 拒绝。

### Web App 与 CLI 交互体验

在 Web App 模型选择器中，零轮次或命中 `"preserve"` 时点击目标模型会直接切换，不弹确认框。

当活跃上下文已有已提交轮次且满足 `"preserve"` 时，选择器同时提供显式的「压缩并切换」次要操作。

提示「将先压缩上下文」的确认框仅在实际会执行 `"compact"` 时才弹出。

在 `penguin chat` 中，`/switch-model <provider> <model_id>` 缺省为 `"auto"`，并支持 `--preserve` 与 `--compact`。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### SDK 契约与上下文预算判定

核心 Session 的 `switchModel` 参数在目标 `provider`、`modelId`、取消信号与审批回调之外，新增可选 `mode`（`"auto"` | `"preserve"` | `"compact"`，缺省为 `"auto"`）。

模型切换拒绝码新增 `"context_exceeds_target"`；当 `"preserve"` 达到或超出目标预算时，在发出任何事件前由 `ModelSwitchRefusedError` 抛出。

目标预算就是 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation) 为目标模型的 `[[models]]` 条目推导出的压缩阈值，与切换完成后 Agent 压缩检查读取的数值一致：

- 压缩开启时，预算为目标模型的自动阈值；Agent 设了手动阈值时取手动阈值，上限为目标窗口减去该窗口的预留量。

- 压缩关闭（`max_context_length` 为 `-1`）且目标模型声明了可用上下文窗口时，上限取目标窗口减去输出安全余量与最小输出 Token 下限。

  达到或超出该上限时，`"preserve"` 以 `context_exceeds_target` 拒绝，而 `"auto"` 通过上下文移交回退执行 `"compact"`。

  若压缩已关闭且目标未声明可用上下文窗口，则不设有限上限，两种模式均选 `"preserve"`。

- 当前估算上下文 Token 等于上一次请求上报的总 Token 加上待结转消息的近似 Token 数。

### 原地上下文替换与滞留会话控制流

从未运行过的 Session 直接在目标模型上重组初始上下文，不写任何磁盘记录。

刚完成压缩、新上下文尚未运行任何轮次时，`"auto"` 与 `"preserve"` 直接替换目标上下文，不重复压缩。

为切换模型加载 Session 时，即便会话标有滞留状态，Trace 恢复流程仍从磁盘载入完整的已提交历史。

当开启的上下文已有已提交轮次时，`switchModel` 在触碰旧模型前先完成 `"auto"` 或 `"preserve"` 判定：

1. `switchModel` 仅校验目标模型，并将估算 Token 与目标预算对比。

2. 一旦判定走 `"preserve"`，`switchModel` 跳过旧模型校验，绝不调用旧模型。

   历史装得进目标预算的滞留会话因此能保住全部轮次，避免退化为 `[model_switch_from]` 提示。

3. 仅当 `"auto"` 下估算 Token 达到或超出目标预算，或显式指定 `mode` 为 `"compact"` 时，才检查旧模型。

   若此时旧模型不可达，`switchModel` 在不调用旧模型的前提下写入 `[model_switch_from]` 移交提示。

4. 走 `"preserve"` 时，核心上下文引擎在内存中保留已提交的消息轮次，仅在压缩时清空。

5. 上下文组装固定当前开启分片的生效系统提示词，不再从磁盘重读 `AGENTS.md`、Memory、Skills 或当前日期。

   固定系统提示词既与开启分片上的会话恢复一致，也能在切回模型 A 时保住缓存前缀命中。

   Session 同步更新内存态的 `provider`、`model_id` 与 `model_context_window` 元数据，不写入新的 `session_meta`。

   运行环境同时更新工具配置、凭据保险库绑定与视觉回退描述器，复用既有的工具调用 ID 分配器，并在工具集变化时发出 `tool_list_ready`。

6. 上下文引擎对已提交历史执行线端投影，并将投影后的消息列表注入目标 LLM 客户端。

7. 上下文引擎替换当前 LLM 客户端，保留轮次计数与待结转消息，且不挂载分片轮转标记。

8. `switchModel` 向当前活跃 Trace 分片追加并推送指明目标 `provider` 与 `model_id` 的 `session_update`。

### 零新增 AMSP 记录类型与 Trace 恢复重放

按 [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation)，本设计不新增任何 AMSP 记录类型或 `model_msg` 字段。

自 [`#1653`](https://github.com/Prism-Shadow/penguin-harness/pull/1653) 起，`switchModel` 已直接把 `session_update` 写进当前分片，不再提前新建空分片文件。

在逐轮 Trace 重放中，`session_update` 属于 `event_msg`，不会清空累积历史或轮次计数，且其后一旦出现新的 `request_begin` 就会清除待生效切换标记。

只需三处对齐，就能让无损切换刚结束、尚未发出下一轮请求的分片同样保持开启：

1. **所有关闭上下文的切换均写入成对压缩事件。** 旧模型可达时的 `"compact"` 本就会在 `session_update` 前写入 `compaction_begin` 与完成的 `compaction_end`。

   上下文移交在压缩关闭时，于 `session_update` 前写入不带 `error_code` 的 `mode: "discard"` 压缩事件对。

   因旧模型凭据缺失或失效而触发移交时，则在 `compaction_end` 上标记 `error_code: "auth"`。

2. **末尾未伴随压缩的 `session_update` 保持历史开启。** 在 Trace 重放中，末尾不带闭合压缩事件对的 `session_update` 不再丢弃已提交历史去生成 `[model_switch_from]`。

   Trace 重放直接按每条 `session_update` 更新当前生效的 `provider` 与 `model_id`，同时完整保留已提交历史与轮次计数。

3. **上下文统计、计费分析与会话分叉同步对齐。** 上下文构成读取器仅在存在闭合压缩区间时将分片标为已关闭。

   Trace 分页读取、费用分析与会话分叉读取器跟踪分片内的 `session_update`，按每轮实际模型展示轮次、计算单价并确定分叉目标模型。

### 来源模型跟踪与跨供应商线端投影

AMSP 的 `thinking` 记录携带可读 `thinking` 文本与存放加密签名或推理元数据的可选 `fidelity`，而 `inline_thinking` 记录携带二进制或脱敏推理状态与可选 `fidelity`。

`text`、`inline_data` 与 `tool_call` 记录同样带有可选 `fidelity`，用于保存阶段标记与思维签名。

LLM 客户端历史边界只接收 `model_msg` 记录（`session_meta` 与 `session_update` 不会进入其中），且核心引擎绝不硬编码模型或厂商名称。

因此内存态执行与 Trace 重放在已提交历史旁，按稳定的记录 `id` 或轮次信封在内存中记录每轮已提交消息的来源 `ModelRef`（`provider` 与 `model_id`）。

按稳定记录 `id` 或轮次信封索引来源模型，在历史图片折叠等非原地克隆生成新对象引用时依然稳固，避免了基于对象引用的 `WeakMap` 在克隆后静默丢失键值的问题。

向目标 LLM 客户端注入历史前，线端投影在不改动磁盘 Trace 的前提下构造净化后的消息列表：

- **来源 `ModelRef` 与目标相同**：记录原样透传，`thinking`、`inline_thinking`、`tool_call_id` 与 `fidelity` 完整交由 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 发送。

- **来源 `ModelRef` 与目标不同**：异源 `fidelity` 与异源推理载荷无法跨模型验签，原样发送会触发 HTTP `400` 拒绝或污染输出：

  - 异源 `thinking` 与异源 `inline_thinking` 记录从投影消息列表中完整省略。

  - 已提交的 `text`、`tool_call` 与 `inline_data` 记录原位保留，仅剥离异源 `fidelity`。

  - 仅当省略异源推理后整轮已提交的 assistant 消息既无 `text` 也无 `tool_call` 记录时，投影才合成一条最小占位 assistant `text` 记录（`"[prior reasoning omitted]"`）。

  - 每一对 `tool_call` 与 `tool_call_output` 始终按原顺序保持 1 对 1 配对；当目标协议要求字母数字与受限长度的调用标识符时，投影在配对两侧对称归一化异源 `tool_call_id`，而磁盘 Trace 上的原始标识符逐字节不变。

### 切往非视觉模型的历史图片投影

从视觉模型无损切往不支持视觉的目标模型时，前序轮次可能带有图片记录。

磁盘上的 Trace 分片原样保留所有 `image_url`、`inline_data` 与 `tool_call_output.images`，供日后切回视觉模型时使用。

向目标 LLM 客户端注入历史前，线端投影在内存中非破坏性地折叠历史图片，不改动已提交的 Trace 记录。

历史 `image_url` 与图片 `inline_data` 映射为纯文本说明，`tool_call_output` 剥离 `images` 并保留配对的 `tool_call_id`。

切换后新收到的图片输入，照常走更新后的图片折叠与视觉描述器流程。

### HTTP 接口、服务端运行时、Web App 与 CLI

- **HTTP 路由**：`POST /api/sessions/:sessionId/switch-model` 接收可选 `mode?: "auto" | "preserve" | "compact"`，缺省为 `"auto"`。

- **拒绝状态码**：带 `"context_exceeds_target"` 的 `ModelSwitchRefusedError` 映射为 HTTP `409`（错误码 `"context_exceeds_target"`），并在 CLI 中输出平实的拒绝说明。

- **服务端会话管理器**：走 `"preserve"` 时，服务端广播 `session_update`、更新会话记录并清除滞留标记，不再发出 `"compacting"` 状态。

  当 `whenIdle: true` 在运行中会话后排队切换时，服务端先保存 `mode` 并校验目标模型，待当前运行结束后再评估上下文预算。

- **Web App**：模型选择器检查分片末尾是否刚完成压缩，并对比当前活跃上下文 Token 与目标模型的压缩阈值。

  零轮次、刚完成压缩及命中 `"preserve"` 的切换均直接以 `mode: "auto"` 发起请求，不弹确认框，同时保留「压缩并切换」入口。

  确认对话框仅在确实会执行压缩或上下文移交时打开。

- **CLI**：`/switch-model` 解析 `--preserve` 与 `--compact`，并在命令帮助中说明三种模式。

## Invariants
[invariants]: #invariants

### 无损切换不改动既有记录

> 无论一段开启的上下文内发生多少次[无损切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)，该 Trace 分片上已写入的每一轮 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 记录都逐字节保持原样。

为目标模型适配历史格式的工作严格限定在[线端投影](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)阶段完成，绝不改写或裁剪磁盘记录。

分片开头元数据与模型更新事件界定[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)，工具输出、工具调用 ID、图片与原始签名均原样留存。

一旦切换改动磁盘记录，审计可追溯性就会受损，切回原模型时也无法找回原有签名与图片。

### 重放与内存上下文跨模型更新等价

> 无论会话在内存中继续运行还是重启后从 Trace 分片恢复，未经压缩的[无损切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)都会得到相同的当前模型、已提交历史与[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)。

关闭分片上下文的唯一标志是已完成的压缩区间，未伴随压缩的模型更新只在开启分片内推进模型。

内存态执行与恢复重放均按稳定的记录或轮次标识跟踪每轮的来源模型，并将整段开启分片投影到最新的当前模型。

若缺少这一等价性，无损切换后一旦重启服务，恢复流程就会静默丢弃内存会话原本保有的历史。

### 异源模型签名不跨模型边界发送

> 每当[线端投影](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)为目标模型准备历史时，具有不同[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)的私有保真数据与推理记录绝不原样发往目标供应商。

加密思维签名、二进制推理载荷与供应商阶段标记仅对生成它们的那个模型引用有效。

线端投影省略异源推理记录、剥离异源保真数据并对称归一化不兼容的工具调用 ID，同时完整保留 assistant 正文与 1 对 1 工具调用配对。

把一家供应商的私有签名或不兼容调用标识符发给另一家供应商，会在切换后首轮就触发校验拒绝。

## Drawbacks
[drawbacks]: #drawbacks

单个 Trace 分片在经过无损切换后可能包含由多个模型生成的轮次。

原先只读一次分片开头 `session_meta` 的读取逻辑，在按轮归属模型时必须一并跟踪 `session_update` 记录。

从模型 A 切到模型 B 的首轮请求在模型 B 侧仍是一次冷缓存写入。

切回模型 A 后，前缀缓存也只能复用到模型 B 发言之前的那段前缀。

切换前的预算判断依赖旧模型上报的 `token_usage` 与字符启发式估算，而非目标专属分词器。

压缩预留量留出 8,192 至 32,768 Token，足以安全吸收常规分词差异。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### 采用三种显式模式并以 `"auto"` 为缺省值

缺省采用 `"auto"` 省去了日常切换的摘要等待、额外开销与细节丢失，同时防止小窗口目标溢出。

保留 `"compact"` 让用户可在长对话臃肿时主动压缩后再切换。

提供 `"preserve"` 则通过 `409 context_exceeds_target` 为 SDK 与 API 调用方提供明确的快速失败错误，避免静默压缩。

### 省略异源推理记录，而非包裹 `<thinking>` 标签混入可见回复

一种备选方案是把非空异源 `thinking` 文本包进 `<thinking>…</thinking>` 标签，转换成普通 assistant `text` 记录。

把字面 `<thinking>` 标签混入可见 assistant 正文，会诱导目标模型在面向用户的正常回复里模仿输出裸 `<thinking>` 标签。

未经验签的异源草稿推理还会白占上下文 Token（其结论本就体现在已提交的 `text` 与 `tool_call` 中），并与把 `<think>`、`</think>` 当作特殊控制词元的模型家族冲突，而各模型原生多轮模板本就会在跨轮时丢弃历史推理内容。

直接省略异源 `thinking` 与 `inline_thinking` 记录，仅在整轮 assistant 消息既无 `text` 也无 `tool_call` 时填入 `"[prior reasoning omitted]"`，既避免了提示词污染，也与原生多轮模板一致。

### 在原 Trace 分片内保留历史，而非轮转分片

[Issue #1962](https://github.com/Prism-Shadow/penguin-harness/issues/1962) 对比了留在原分片内与轮转新分片两种落盘方案。

把已提交轮次复制进新分片会让 JSONL 记录翻倍，还会污染搜索并破坏消息唯一性。

跨分片拼接重放则会打破单个开启分片承载完整活跃上下文的 Trace 规则。

让 `"preserve"` 留在当前分片内，以零重复记录保住了这一单分片结构。

### 复用 `session_update`，而非新增 AMSP 记录

新增专用切换事件或在每条 `model_msg` 上写入模型字段，均违反 [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation) 词汇表封闭原则。

所有关闭上下文的切换均在 `session_update` 前写入 `compaction_end`，而 `"preserve"` 只写 `session_update`，既有记录已完全够用。

### 不做此事的代价

每次中途换模型都会继续抹掉源码细节、多花摘要费用、击穿前缀缓存，并让过期密钥会话丢失可读历史。

## Prior art
[prior-art]: #prior-art

[pi-mono](https://github.com/badlogic/pi-mono) 在统一消息列表上支持跨 Anthropic、OpenAI 与 Gemini 的会话内模型切换。

它仅在重放给同一模型时保留思维签名，跨模型时剥离或省略不兼容的推理块，并保持工具调用配对完整。

[Codex CLI](https://github.com/openai/codex) 与 [OpenCode](https://github.com/sst/opencode) 同样在活跃历史上原地切模型，仅在逼近窗口上限时压缩。

[MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 将可移植的 `UniMessage` 项与私有 `fidelity` 映射分离，在 LLM 客户端层提供了清晰的线端投影边界。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **末尾仅带裸 `session_update` 的存量分片**：PRFC-0043 之前，旧模型不可达时的上下文移交会留下不带 `compaction_end` 的 `session_update`。

  按新规则恢复这类分片时，只要历史装得下，系统就会把完好轮次直接重放给目标模型。

  实现评审阶段将确认对磁盘上这类存量分片直接走无损重放是否符合预期。

- **同供应商同系列模型的签名兼容**：为保证核心引擎不含供应商规则，核心层按 `provider` 与 `model_id` 精确相等判定。

  后续是否由 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 提供同系列兼容判断，可独立演进且不改 Trace 格式。

- **「压缩并切换」次要入口布局**：该操作放在模型行右侧还是选择器底部，留待实现阶段定稿。

## Future possibilities
[future-possibilities]: #future-possibilities

- **单轮临时问诊其他模型**：工作流可基于完整上下文向第二模型提问一轮，随后自动切回主模型。

- **切换前预览目标窗口占用**：模型选择器可在候选小窗口模型旁直接显示预估上下文占用比例。

---

## Changes

### v1.0.0

- 原生于本仓库的初始草案。

# PRFC-0043 会话内可选无损模型切换

[English](PRFC-0043-lossless-model-switch.md)

- Feature Name: `lossless-model-switch`
- Start Date: 2026-11-30
- PRFC PR: none yet (native to this repository)
- Design Issue: [Prism-Shadow/penguin-harness#1962](https://github.com/Prism-Shadow/penguin-harness/issues/1962)
- Implementation PR: —（本 RFC 落地后由独立实现 PR 承载）

## Summary
[summary]: #summary

本 RFC 将 [`packages/core/src/session.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/session.ts) 中的会话内模型切换与强制上下文压缩解耦。

它新增显式的 `mode` 选项，支持 `"auto"`、`"preserve"` 与 `"compact"`，缺省为 `"auto"`。

该选项覆盖核心 SDK、`POST /api/sessions/:sessionId/switch-model`、CLI `/switch-model` 与 Web App 选择器。

在 `"preserve"` 下，切换直接向当前开启分片追加 `session_update`，不跑摘要也不轮转文件。

Session 保留已提交的 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 历史，并为 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 净化异源签名与图片。

## Motivation
[motivation]: #motivation

当前的模型切换机制在活跃会话中带来三个问题。

### 强制压缩在任务中途抹掉精确代码上下文

目前只要 `sessionTurns > 0`，[`packages/core/src/session.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/session.ts#L1057-L1119) 中的 `Session.switchModel` 总会先压缩整段对话。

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

目前 `Session.switchModel` 会退化到 `handOverContext`，丢弃内存中的全部轮次。

新分片开头只留下一条带旧文件路径的 `[model_switch_from]` 提示。

哪怕旧轮次装得进目标窗口，目标模型也只能手动读取原始 JSONL 文件来恢复背景。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **切换模式**：控制会话内模型切换如何处理活跃上下文的策略，取值为 `"auto"`、`"preserve"` 或 `"compact"`。

- **无损切换**：即 `"preserve"` 模式，在当前开启分片内原地换模型，完整保留每轮已提交记录。

- **压缩切换**：即 `"compact"` 模式，先生成摘要或写入移交说明，再于下次写入时轮转分片。

- **每轮的来源模型**：由分片开头 `session_meta` 与后续 `session_update` 按顺序确定的每轮来源 `provider` 与 `model_id`。

- **线端投影**：把历史注入目标模型客户端前，在内存中只读适配已提交记录的转换步骤。

### 三种模式的行为

- **`"auto"`**：缺省模式。只要估算的上下文 Token 低于目标模型的有效压缩阈值，就自动选用 `"preserve"`。

  当估算的上下文 Token 达到或超过该阈值时，`"auto"` 自动回退为 `"compact"`。

- **`"preserve"`**：立即执行原地无损切换，不向旧模型发起任何请求。

  若估算的上下文 Token 已达到或超过目标阈值，则在发出事件前直接返回 `409 context_exceeds_target`。

- **`"compact"`**：当调用方显式指定，或需整理超长对话时，执行既有的摘要压缩与分片轮转流程。

### 典型工作流示例

#### 从快速探索模型切到深度推理模型再切回

假设用户用模型 A 读取三个模块并运行失败测试，占用 18K Token。

用户在会话工具栏选择具备 200K 窗口的模型 B。

在 `"auto"` 下，18K 远低于模型 B 阈值，Session 直接无损切换。

`session_update` 追加到当前分片，不弹确认框也不跑摘要，切换瞬间完成。

模型 B 直接读取精确行号与测试报错。给出分析后，用户再切回模型 A 改代码。

分片前部由模型 A 生成的轮次未变。模型 A 仍能复用模型 B 发言前的缓存前缀。

#### 无损恢复凭据失效的滞留会话

假设供应商 X 上的 Session 因密钥返回 `401` 错误而停在任务中途。

用户在工具栏改选供应商 Y 下已配置好的模型。

过去因供应商 X 无法生成摘要，切换会丢掉历史，只留 `[model_switch_from]` 路径提示。

现在 `"auto"` 先对比估算 Token 与供应商 Y 的阈值，全程不触碰供应商 X。

只要历史装得下，`"preserve"` 就直接切到供应商 Y，不调用失效的供应商 X。

#### 切往窗口更小的本地模型

假设当前会话累积了 90K Token，用户切往本地 32K 模型。

该目标模型的有效压缩阈值为 24,576 Token。

在 `"auto"` 下，Web App 发现 90K 超出 24,576。它先弹出确认框，确认后跑 `"compact"`。

若调用方显式传入 `mode: "preserve"`，服务端在写盘前直接以 `409 context_exceeds_target` 拒绝。

### Web App 与 CLI 交互体验

在 [`packages/web/src/features/chat/`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/web/src/features/chat) 中，零轮次或命中 `"preserve"` 时点击目标模型会直接切换，不弹确认框。

当 `sessionTurns > 0` 且满足 `"preserve"` 时，选择器同时提供显式的「压缩并切换」次要操作。

提示「将先压缩上下文」的确认框仅在实际会执行 `"compact"` 时才弹出。

在 `penguin chat` 中，`/switch-model <provider> <model_id>` 缺省为 `"auto"`，并支持 `--preserve` 与 `--compact`。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### SDK 接口与上下文预算判定

[`packages/core/src/session.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/session.ts#L260-L266) 中的 `ModelSwitchOptions` 新增可选字段 `mode`：

```ts
export type ModelSwitchMode = "auto" | "preserve" | "compact";

export interface ModelSwitchOptions {
  provider: string;
  modelId: string;
  mode?: ModelSwitchMode;
  signal?: AbortSignal;
  approve?: ApproveFn;
}
```

`ModelSwitchRefusal` 新增 `"context_exceeds_target"`，当 `"preserve"` 超出目标预算时在发出事件前由 `ModelSwitchRefusedError` 抛出。

预算计算直接复用 [`packages/core/src/llm/context-limits.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/context-limits.ts#L229-L233) 中的 `effectiveMaxContextLength`：

- 当 `configuredMaxContextLength > 0` 时，预算为 `min(configuredMaxContextLength, window - compactionReserve(window))`，未配窗口时回退至 `DEFAULT_CONTEXT_WINDOW`。

- 当 `configuredMaxContextLength <= 0` 且 `resolveContextWindow(targetContextWindow)` 有定义时，上限取 `targetContextWindow - OUTPUT_SAFETY_MARGIN - MIN_OUTPUT_TOKENS`。

  达到或超出该上限时，`"preserve"` 以 `context_exceeds_target` 拒绝，而 `"auto"` 回退至 `handOverContext` 执行 `"compact"`。

  若压缩已关闭且 `resolveContextWindow(targetContextWindow)` 未定义，则不设有限上限，两种模式均选 `"preserve"`。

- 当前估算 Token 取 `lastRequestTotal + approximateMessagesTokens(pendingCarryOver)`，恢复会话时已由 `GenerativeModel.setHistory` 完成初始化。

### 原地上下文替换与滞留会话控制流

从未运行过的 Session 直接在目标模型上重组初始上下文，不写任何磁盘记录。

刚完成压缩、`fromCompaction` 为真且 `this.sessionTurns === 0` 时，`"auto"` 与 `"preserve"` 直接替换目标上下文，不重复压缩。

在 [`packages/server/src/runtime/session-manager.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/session-manager.ts#L2022-L2088) 带 `{ switchTo }` 的 `ensureEntry` 中，哪怕 `entry.stranded` 为真，`SessionLoader.load` 也已通过 `resumeTrace` 载入完整 `history`。

当 `sessionTurns > 0` 时，`Session.switchModel` 在触碰旧模型前先完成 `"auto"` 或 `"preserve"` 判定：

1. `Session.switchModel` 仅通过 `modelSwitch.validate(target)` 校验目标模型，并将估算 Token 与目标预算对比。

2. 一旦判定走 `"preserve"`，`Session.switchModel` 跳过 `modelSwitch.validate(from)`，绝不调用旧模型。

   历史装得进目标窗口的滞留会话因此能保住全部轮次，避免退化为 `[model_switch_from]` 提示。

3. 仅当 `"auto"` 下估算 Token 超出目标预算，或显式指定 `mode === "compact"` 时，才检查 `from`。

   若此时 `from` 不可达，`switchModel` 在不调用 `from` 的前提下写入 `[model_switch_from]` 移交提示。

4. 走 `"preserve"` 时，[`packages/core/src/engine/context-engine.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/engine/context-engine.ts) 在内存中保留已提交的 `CompleteModelMessage[]`，仅在压缩时清空。

5. [`packages/core/src/agent.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/agent.ts) 的 `assembleContext` 直接固定开启分片的 `current.systemPrompt`。它不再从磁盘重读 `AGENTS.md`、Memory、Skills 或日期。

   这既与开启分片上的 `resumeSession` 一致，也能在切回模型 A 时保住缓存前缀命中。

   `Session` 同步更新内存态 `meta` 的 `provider`、`model_id` 与 `model_context_window`，不写入新的 `session_meta`。

   开启器同时更新 `Environment` 的 `toolConfig`、`vault` 与 `visionDescriber`，复用 `ToolCallIdAllocator`，并在工具集变化时发出 `tool_list_ready`。

6. `ContextEngine` 生成净化后的 `CompleteModelMessage[]` 投影，传入 [`packages/core/src/llm/generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts#L1183-L1201) 的 `GenerativeModel.setHistory`。

7. `ContextEngine` 替换 `this.llm`，保留 `sessionTurns` 与 `pendingCarryOver`，并保持 `pendingTraceRotation` 为 `false`。

8. `Session.switchModel` 向当前活跃分片追加并推送指明目标 `provider` 与 `model_id` 的 `session_update`。

### 零新增 AMSP 记录类型与 Trace 恢复重放

按 [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation) 与 [`packages/amsp/src/records/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts)，本设计不加新记录类型或 `model_msg` 字段。

自 [`#1653`](https://github.com/Prism-Shadow/penguin-harness/pull/1653) 起，`Session.switchModel` 已直接把 `session_update` 写进当前分片，不再提前新建空分片文件。

在 [`packages/core/src/trace/resume.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/trace/resume.ts#L450-L546) 的逐轮重放循环中，`session_update` 属于 `event_msg`，本就不会清空 `history` 或 `sessionTurns`。

一旦 `session_update` 之后出现新的 `request_begin`，[`packages/amsp/src/records/context-state.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/context-state.ts#L62-L72) 中的 `pendingModel` 也已返回 `undefined`。

只需三处细微对齐，就能让无损切换刚结束、尚未发出下一轮请求的分片同样保持开启：

1. **所有关闭上下文的切换均写入成对压缩事件。** 旧模型可达时的 `"compact"` 本就会在 `session_update` 前写入 `compaction_begin` 与完成的 `compaction_end`。

   在 `handOverContext` 中，因 `!this.compaction` 关闭压缩而移交时，在 `session_update` 前写入不带 `error_code` 的 `mode: "discard"` 事件对。

   因 `from` 凭据缺失或失效而无法调用时，则在 `compaction_end` 上标记 `error_code: "auth"`。

2. **末尾未伴随压缩的 `session_update` 保持 `history` 开启。** 在 [`packages/core/src/trace/resume.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/trace/resume.ts#L581-L605) 中，末尾不含 `closingCompaction` 的 `session_update` 不再丢弃 `history` 改发 `[model_switch_from]`。

   `resumeTrace` 直接按每条 `session_update` 更新当前生效的 `provider` 与 `model_id`，同时完整保留 `history` 与 `sessionTurns`。

3. **上下文统计、计费分析与会话分叉同步对齐。** [`library/trace/src/context-breakdown.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/context-breakdown.ts) 与 [`packages/server/src/services/context-breakdown.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/services/context-breakdown.ts) 仅在存在 `closingCompaction` 时将分片标为已关闭。

   [`library/trace/src/trace-service.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/trace-service.ts) 的 `readPage`、`analyzeRecords` 与 `forkSessionTrace` 跟踪分片内的 `session_update`。它们据此更新展示模型、单价与分叉模型。

### 内存态来源模型映射与跨供应商思维块净化

在 [`packages/amsp/src/records/types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts#L205-L280) 中，`ThinkingPayload` 含可读文本 `thinking: string` 与存放加密签名的可选 `fidelity?: Fidelity`。

`InlineThinkingPayload` 含 base64 编码的 `data: string`、`mime_type: string` 与可选 `fidelity?: Fidelity`，承载二进制或脱敏推理状态。

`TextPayload`、`InlineDataPayload` 与 `ToolCallPayload` 同样带有可选 `fidelity?: Fidelity`，用于保存阶段标记与思维签名。

[`packages/core/src/llm/generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts#L170-L185) 的 `GenerativeModel.setHistory` 只接收 `CompleteModelMessage[]` 类型的 `model_msg` 记录，`session_meta` 与 `session_update` 不会进入该数组。

同时 [`packages/core/src`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core/src) 遵守零供应商特判规则，绝不硬编码模型或厂商名称。

因此 `resumeTrace` 与 `ContextEngine` 在每轮提交时维护纯内存态的 `WeakMap<AmspRecord, ModelRef>`，记录每轮的来源模型。

调用 `llm.setHistory` 前，`ContextEngine` 在不改动磁盘 Trace 的前提下构造净化后的 `CompleteModelMessage[]` 投影：

- **来源 `ModelRef` 与目标相同**：记录原样透传，`thinking`、`inline_thinking` 与 `fidelity` 完整交由 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 发送。

- **来源 `ModelRef` 与目标不同**：异源 `fidelity` 在其他模型或供应商处无法验签，原样发送会触发 HTTP `400` 拒绝：

  - 对于 `text`、`tool_call` 与 `inline_data` 记录，投影剥离 `fidelity`，原样保留 `text`、`name`、`arguments` 与 `tool_call_id`。

  - 异源 `inline_thinking` 记录只含不可读的二进制推理字节，直接从投影后的 `CompleteModelMessage[]` 中省略。

  - 异源 `thinking` 记录剥离 `fidelity`；非空 `thinking` 文本转为包裹在 `<thinking>…</thinking>` 标签内的 assistant `text` 记录。

  - 空白异源 `thinking` 直接省略；若整轮 assistant 消息因此变空，则填入 `"[prior reasoning omitted]"` 占位文本。

  - 所有 `tool_call` 与 `tool_call_output` 配对在切换前后始终按原顺序保持一一对应。

### 切往非视觉模型的历史图片投影

从视觉模型无损切往 `modelHasVision === false` 的纯文本模型时，前序轮次可能带有图片记录。

磁盘上的 Trace 分片原样保留所有 `image_url`、`inline_data` 与 `tool_call_output.images`，供日后切回视觉模型时使用。

调用 `llm.setHistory` 前，`ContextEngine` 复用 [`packages/core/src/engine/rejected-images.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/engine/rejected-images.ts) 的非原地替换模式在内存中折叠历史图片。

历史 `image_url` 与图片 `inline_data` 映射为纯文本说明，`tool_call_output` 剥离 `images` 并保留 `tool_call_id`。

切换后新收到的图片输入，照常走更新后的 Session `foldImages` 与 `Environment` `visionDescriber`。

### 服务端 HTTP 接口、`SessionManager`、Web App 与 CLI

- **HTTP 路由**：[`packages/server/src/http/routes/sessions.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/http/routes/sessions.ts#L1632-L1664) 的 `POST /api/sessions/:sessionId/switch-model` 接收可选 `mode?: "auto" | "preserve" | "compact"`，缺省为 `"auto"`。

- **拒绝状态码**：带 `"context_exceeds_target"` 的 `ModelSwitchRefusedError` 映射为 HTTP `409`，并在 [`packages/server/src/cli/session-runtime.messages.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/cli/session-runtime.messages.ts) 中提供 CLI 拒绝提示。

- **`SessionManager.startSwitch`**：在 [`packages/server/src/runtime/session-manager.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/session-manager.ts#L2031-L2154) 中，`"preserve"` 广播 `session_update`、更新数据库行并清除 `entry.stranded`，不再发出虚假的 `"compacting"` 状态。

  当 `whenIdle: true` 排队到 `RuntimeEntry.queuedModel` 时，它会保存 `mode` 并先通过 `validateSwitchTarget` 校验目标。

  待当前运行结束后，它再检查上下文预算。

- **Web App**：[`packages/web/src/features/chat/model-switch.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/chat/model-switch.ts) 的 `SwitchContextShape` 检查 `trailingCompaction`，并对比当前活跃 Token 与目标模型的 `effectiveMaxContextLength`。

  `"empty"`、`"compacted"` 与 `"preserve"` 直接以 `mode: "auto"` 发起请求，不弹确认框，同时保留「压缩并切换」入口。

  `"compact"` 与 `"handover"` 仅在确实需要压缩或移交时打开确认对话框。

- **CLI**：[`packages/cli/src/switch-model-command.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/cli/src/switch-model-command.ts) 解析 `--preserve` 与 `--compact`，并更新 [`packages/server/src/cli/commands/chat.messages.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/cli/commands/chat.messages.ts) 和 [`packages/server/src/cli/commands/run.messages.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/cli/commands/run.messages.ts) 的帮助文案。

## Invariants
[invariants]: #invariants

### 无损切换不改动既有记录

> 无论一段开启的上下文内发生多少次[无损切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)，该 Trace 分片上已写入的每一轮 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 记录都逐字节保持原样。

为目标模型适配历史格式的工作严格限定在[线端投影](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)阶段完成，绝不改写或裁剪磁盘记录。

分片开头元数据与模型更新事件界定[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)。工具输出、图片与原始签名均原样留存。

一旦切换改动磁盘记录，审计可追溯性就会受损。切回原模型时也无法找回原有签名与图片。

### 重放与内存上下文跨模型更新等价

> 无论会话在内存中继续运行还是重启后从 Trace 分片恢复，未经压缩的[无损切换](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)都会得到相同的当前模型、已提交历史与[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)。

关闭分片上下文的唯一标志是已完成压缩区间。未伴随压缩的模型更新只在开启分片内推进模型。

内存态执行与恢复重放均记录每轮的来源模型，并将整段开启分片投影到最新的当前模型。

若缺少这一等价性，无损切换后一旦重启服务，恢复流程就会丢弃内存会话原本保有的历史。

### 异源模型签名不跨模型边界发送

> 每当[线端投影](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)为目标模型组装历史时，具有不同[每轮的来源模型](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)的私有保真数据绝不原样发往目标供应商。

加密思维签名、二进制推理载荷与供应商阶段标记仅对生成它们的那个模型引用有效。

线端投影剥离异源保真数据并将可读推理转为普通文本。同时它完整保留每一对工具调用与输出。

把一家供应商的私有签名发给另一家供应商，会在切换后首轮就触发校验拒绝并中断对话。

## Drawbacks
[drawbacks]: #drawbacks

单个 Trace 分片在经过无损切换后可能包含由多个模型生成的轮次。

原先只读一次分片开头 `session_meta` 的读取逻辑，在按轮归属模型时必须一并扫描 `session_update` 记录。

从模型 A 切到模型 B 的首轮请求在模型 B 侧仍是一次冷缓存写入。

切回模型 A 后，前缀缓存也只能复用到模型 B 发言之前的那段前缀。

切换前的预算判断依赖旧模型上报的 `token_usage` 与字符启发式估算，而非目标专属分词器。

`compactionReserve` 预留 8,192 至 32,768 Token，足以吸收分词差异。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

### 采用三种显式模式并以 `"auto"` 为缺省值

缺省采用 `"auto"` 省去了日常切换的摘要等待与细节丢失，同时防止小窗口目标溢出。

保留 `"compact"` 让用户可在长对话臃肿时主动压缩后再切换。

提供 `"preserve"` 则通过 `409 context_exceeds_target` 为调用方提供明确的快速失败错误，避免静默压缩。

### 在原 Trace 分片内保留历史，而非轮转分片

[Issue #1962](https://github.com/Prism-Shadow/penguin-harness/issues/1962) 对比了留在原分片内与轮转新分片两种落盘方案。

把已提交轮次复制进新分片会让 JSONL 记录翻倍，还会污染搜索并破坏消息唯一性。

跨分片拼接重放则会打破 [`packages/core/src/trace/resume.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/trace/resume.ts) 与 [`library/trace/src/context-breakdown.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/context-breakdown.ts) 中单个开启分片即完整活跃上下文的前提。

让 `"preserve"` 留在当前分片内，以零重复记录保住了这一单分片结构。

### 复用 `session_update`，而非新增 AMSP 记录

新增专用切换事件或在 `model_msg` 上写入模型字段，均违反 [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation) 封闭原则。

所有 `"compact"` 切换均在 `session_update` 前写入 `compaction_end`，而 `"preserve"` 只写 `session_update`，既有记录已完全够用。

### 不做此事的代价

每次中途换模型都会抹掉源码细节、多花摘要费用并击穿缓存。过期密钥会话也会继续丢失可读历史。

## Prior art
[prior-art]: #prior-art

[pi-mono](https://github.com/badlogic/pi-mono) 在单条消息流上支持跨各大厂商的会话内模型切换。

同模型重放时原样保留思维签名，异源重放时转为 `<thinking>` 文本并保留工具配对。

[Codex CLI](https://github.com/openai/codex) 与 [OpenCode](https://github.com/sst/opencode) 同样原地切模型，仅在逼近窗口时压缩。

[MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 将通用 `UniMessage` 与私有 `fidelity` 隔离，为 [`packages/core/src/llm/generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts) 提供了清晰边界。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **末尾仅带裸 `session_update` 的存量分片**：PRFC-0043 之前，旧模型不可达时的 `handOverContext` 会留下不带 `compaction_end` 的 `session_update`。

  按新规则恢复这类分片时，只要历史装得下，系统就会把完好轮次直接重放给目标模型。

  实现评审阶段将确认对磁盘上这类存量分片直接走无损重放是否符合预期。

- **同供应商同系列模型的签名兼容**：为保证 [`packages/core/src`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core/src) 不含供应商规则，核心层按 `provider` 与 `model_id` 精确相等判定。

  后续是否由 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 提供同系列兼容判断，可独立演进且不改 Trace 格式。

- **「压缩并切换」次要入口布局**：该操作放在模型行右侧还是选择器底部，留待实现 PR 定稿。

## Future possibilities
[future-possibilities]: #future-possibilities

- **单轮临时问诊其他模型**：工作流可基于完整上下文向第二模型提问一轮，随后自动切回主模型。

- **切换前预览目标窗口占用**：模型选择器可在候选小窗口模型旁直接显示预估上下文占用比例。

---

## Changes

### v1.0.0

- 原生于本仓库的初始草案。

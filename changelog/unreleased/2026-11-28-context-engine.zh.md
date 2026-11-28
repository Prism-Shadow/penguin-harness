# 上下文引擎按职责拆成模块，交接的压缩把交接说明写进结束事件

- **Date:** 2026-11-28
- **Type:** feature
- **Scope:** `core`, `amsp`, `web`, `trace`, `docs`
- **PR:** [#0000](https://github.com/Prism-Shadow/penguin-harness/pull/0000)
- **Breaking:** yes — 嵌入方自己提供的 `ContextEngineDeps.buildHandoff` 改在 `compaction_end` 写下之前调用

[English](2026-11-28-context-engine.md)

上下文引擎的行为没有变，内部按职责拆成了一事一模块。取不到完整摘要而完成的 summarize 压缩，把交接说明记在了自己的 `compaction_end` 上：新上下文开头的那段文本，以及被关闭的 Trace 文件的路径。Web App 的压缩行在压缩定格时就显示这段交接说明，并把压缩期间的工具调用与压缩结果并列成行。

## 引擎

- `packages/core/src/engine/context-engine.ts` 按职责拆开：一次模型请求（`request.ts`）、工具调用的审批与执行（`tool-calls.ts`）、未走完的一轮还欠模型的输入（`carry-over.ts`）、重连的退避阶梯（`reconnect.ts`）、steering 队列（`steering.ts`）、上下文开出的 Trace 文件（`context-trace.ts`）、压缩设置及其触发与可用性两条判定（`compaction-policy.ts`）、summarize 压缩的各次请求（`compaction.ts`）、由引擎自行应答的 Provider 拒绝（`refusal.ts`），以及与组合层之间的契约（`engine-deps.ts`）。`context-engine.ts` 只留 Task 循环与上下文的状态。
- 一次请求不再接收 `span` 开关与四个重试参数。Task 循环与压缩循环各自说明这次请求的结局怎样记、哪些记录上流、工具调用到达时怎样处理。
- 压缩的请求循环返回它怎样结束：得到摘要、没有摘要（附统一错误对），或被中断。压缩的结局成为 `summary`、`handoff`、`aborted`、`failed` 四者之一。discard、summarize 的两种完成与请求被拒的交接，经同一个步骤关闭上下文。
- 请求、重试、工具轮、计费、思考等级、图片处理、交接文件、Trace 指针与重放都与此前相同。

## 记录

- `compaction_end` 新增可选字段 `handoff: { text, trace_path? }`，凡 `completed` 且带统一错误对的结束事件都带。`text` 是新上下文开头的那条 user 文本的原文：就地的交接说明为 `[context_summary]` 块，模型切换为它的 `[model_switch_from]` 块。`trace_path` 是被关闭的 Trace 文件的绝对路径，Session 不写 Trace 时没有。
- 压缩以哪种方式完成，仍只看统一错误对：该字段出现之前写下的记录读法不变，重放也不读这个字段。
- 引擎改为先构造开头、后写 `compaction_end`。交接说明照旧引述这条结束事件的错误对：`ContextEngineDeps.buildHandoff` 以第二个参数收到它，Session 把它接在从被关闭的文件读到的记录之后。
- 分叉 Session 时，被复制的 `compaction_end` 上的 `handoff` 与开头那段文本一样，改写为分叉自己的 scratchpad 与 Trace 文件。
- `@prismshadow/amsp` 导出 `CompactionHandoff` 类型，`compactionEnd()` 多了 `handoff` 参数。

## Web App

- 压缩行把压缩期间的每个工具调用各列为一行，与「思考」「压缩结果」并列，原先把它们包起来的「工作」一节去掉了。等待审批的调用在它自己那一行显示按钮。
- 没有完整摘要的压缩行，「交接说明」一节取自 `compaction_end.handoff`：压缩定格时即出现，不必刷新，其中的 Trace 文件取自记录。
- 该字段出现之前写下的 Trace，仍由新上下文开头的那段文本得到这一节。
- 组件库里的 harness Session 在两处降级的结束事件上记下了交接说明，它的模型切换压缩在给出摘要的同一个回复里写了一个交接文件。
- 文档的 AMSP 记录页列出了该字段，agent-loop 页写明了这些行。

## 兼容性

- 自行构造 `ContextEngine` 并提供 `buildHandoff` 的嵌入方，须改从回调的第二个参数取得收尾的 `compaction_end`：回调在这条记录写下之前运行，此时 Trace 文件里还没有它。经 `Agent` 创建的 Session 无须改动。
- 早于本次改动的版本会忽略 `handoff`，读带有它的 Trace 与此前相同。

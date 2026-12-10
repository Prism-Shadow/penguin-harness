# 上下文引擎的循环收进一个文件，上下文的每种关闭方式归于同一步，交接的压缩把交接说明写进结束事件

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `core`, `amsp`, `web`, `trace`, `docs`
- **PR:** [#1950](https://github.com/Prism-Shadow/penguin-harness/pull/1950)
- **Breaking:** yes — 嵌入方自己提供的 `ContextEngineDeps.buildHandoff` 改在 `compaction_end` 写下之前调用

[English](2026-12-09-context-engine.md)

上下文引擎围绕一个核心文件重建。`packages/core/src/engine/context-engine.ts` 容纳完整的算法——Task 循环、一次请求及其工具调用、压缩，以及上下文的状态——旁边的辅助文件不持有任何状态。取不到完整摘要而完成的 summarize 压缩，把交接说明记在了自己的 `compaction_end` 上：新上下文开头的那段文本，以及被关闭的 Trace 文件的路径。Web App 的压缩行在压缩定格时就显示这段交接说明。

## 引擎

- `context-engine.ts` 保有全部状态字段与全部状态迁移，自上而下读下来就是这个循环：Task、一次请求、一次压缩。一次请求的结局只判定一次，得到唯一的下一步（`commit`、`stop`、`resend`、`hand_off`、`wait`、`give_up`），由发出请求的那个循环执行。
- 纯辅助逻辑各自成文件，放在它旁边：与组合层之间的契约（`types.ts`）、未提交的一轮留待重发的输入（`carry-over.ts`）、由引擎自行应答的 Provider 拒绝（`refusal.ts`）、重连退避阶梯的算术（`backoff.ts`）、压缩的各条判定（`compaction-rules.ts`）、steering 输入（`steering.ts`）、引擎自己写出的工具输出（`tool-calls.ts`）、宿主回调（`host-calls.ts`）、尽力而为的 Trace 写入（`trace-writes.ts`）与 payload 读取（`payloads.ts`）。`context-engine.ts` 原先导出的内容照旧由它导出。
- 上下文的每种关闭方式——得到摘要、取不到摘要时的交接说明、请求被拒的交接、discard、模型切换、中断——都归于同一步 `closeContext`，差异以数据形式传入。原先围绕轮换、各为一种方式做准备的那几个函数已移除。
- 一次请求的记录到达输出流少经过一层生成器，一次 Trace 写入由两个 Promise 减为一个，合并队列出队为常数时间。
- LLM 对象的流抛出异常时，这次请求以 `fatal` 结束，带上抛出的文本并照常写下 `request_end`；运行按请求失败结束，这一轮留待重试。此前异常会逃出运行，工具仍在执行时还可能成为未处理的 rejection。
- 审批回调、pre-tool-use hook 或 user-prompt hook 迟迟不应答时，中断仍能结束 Task。回调在中断之后才 reject，也不会留下未处理的 rejection。
- Task 中途打开的上下文，其开头文本由引擎持有，直到某次请求把它带走；消费方在压缩之后立即停止读取，也不再丢失它。
- LLM 对象自己报告 `image_rejected` 而被拒的带图请求，`retry_in_ms` 写为 `0`，与实际的等待一致。
- 请求、重试、工具轮、计费、思考等级、图片处理、交接文件、Trace 指针与重放都与此前相同。

## 记录

- `compaction_end` 新增可选字段 `handoff: { text, trace_path? }`，凡 `completed` 且带统一错误对的结束事件都带。`text` 是新上下文开头的那条 user 文本的原文：就地的交接说明为 `[context_summary]` 块，模型切换为它的 `[model_switch_from]` 块。`trace_path` 是被关闭的 Trace 文件的绝对路径，Session 不写 Trace 时没有。
- 压缩以哪种方式完成，仍只看统一错误对：该字段出现之前写下的记录读法不变，重放也不读这个字段。
- 引擎改为先构造开头、后写 `compaction_end`。交接说明照旧引述这条结束事件的错误对：`ContextEngineDeps.buildHandoff` 以第二个参数收到它，Session 把它接在从被关闭的文件读到的记录之后。
- 分叉 Session 时，被复制的 `compaction_end` 上的 `handoff` 与开头那段文本一样，改写为分叉自己的 scratchpad 与 Trace 文件。
- `@prismshadow/amsp` 导出 `CompactionHandoff` 类型，`compactionEnd()` 多了 `handoff` 参数。

## Web App

- 没有完整摘要的压缩行，「交接说明」一节取自 `compaction_end.handoff`：压缩定格时即出现，不必刷新，其中的 Trace 文件取自记录。
- 该字段出现之前写下的 Trace，仍由新上下文开头的那段文本得到这一节。
- 组件库里的 harness Session 在两处降级的结束事件上记下了交接说明。
- 文档的 AMSP 记录页列出了该字段。

## 兼容性

- 自行构造 `ContextEngine` 并提供 `buildHandoff` 的嵌入方，须改从回调的第二个参数取得收尾的 `compaction_end`：回调在这条记录写下之前运行，此时 Trace 文件里还没有它。经 `Agent` 创建的 Session 无须改动。
- 早于本次改动的版本会忽略 `handoff`，读带有它的 Trace 与此前相同。磁盘上的数据无须迁移。
- `handoff` 出现之前写下的 Trace 见[本批次的向后兼容说明](2026-12-08-backward-compatibility.zh.md)（第 3 节）。

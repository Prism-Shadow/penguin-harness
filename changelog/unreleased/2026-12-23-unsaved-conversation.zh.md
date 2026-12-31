# 磁盘拒绝写入时，对话会保留并说明

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `agent`, `trace`, `session`, `platform`, `http`, `server`, `web`, `ui`, `docs`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2343](https://github.com/Prism-Shadow/penguin-harness/pull/2343)

[English](2026-12-23-unsaved-conversation.md)

磁盘已满或数据文件夹不可写时，对话照常进行，看上去也已完成，但消息从未写入磁盘，刷新后就不见了。现在 PenguinHarness 会把它们留在内存里，能写入时再按顺序保存。在此之前，输入框上方会有一行字说明对话有一部分没有保存以及原因，关闭或刷新页面前会先询问。

## 细节

- 从第一条被拒绝的记录起，Trace 写入器会把之后的记录也留在内存里，每三秒再试一次。只写了一半的记录会从文件中去掉。
- 有记录未写入的 Session 保持加载，刷新页面后仍能看到这些内容；压缩上下文时会从内存读取它们。已结束的子 Agent 会继续保存，Trace 写入后才能接着对话。启动时数据库没有空间的子 Agent，会在有空间后立即登记并获得标题。
- 磁盘已满时，对话仍能打开，也仍在列表里：历史索引写不进去的内容留在内存里，直到下次启动。
- 服务器结束时会做最后一次尝试，仍未写入的记录会丢失。
- 因磁盘已满而失败的请求会直接说明原因：页面上有提示，API 返回 507 `disk_full`。
- API：`SessionInfo.unsaved` 带有原因（`disk_full`、`no_permission`、`other`）和时间；用户通道新增事件 `session_unsaved`。
- Core：新增 `Session.unsavedTrace()` 和 `Session.onUnsavedTrace()`。磁盘拒绝写入记录时，`Writer.write` 不再抛出错误。

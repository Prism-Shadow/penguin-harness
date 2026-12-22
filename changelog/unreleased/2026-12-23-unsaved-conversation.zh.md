# 磁盘拒绝写入时，对话会保留并说明

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `platform`, `server`, `web`, `docs`

[English](2026-12-23-unsaved-conversation.md)

磁盘已满或数据文件夹不可写时，对话照常进行，看上去也已完成，但消息从未写入磁盘。只有服务器的 stderr 有提示，刷新后这些消息就不见了。现在 PenguinHarness 会把它们留在内存里，磁盘恢复后立即写入。在此之前，输入框上方会有一行字说明对话没有保存以及原因，关闭或刷新页面前会先询问。

## 细节

- Trace 写入器会留住被拒绝的记录和之后的所有记录，并按顺序重试：下一次写入时重试，此外每三秒重试一次。只写了一半的记录从断开处接着写，最终仍是完整的一行。
- 有记录未写入的 Session 保持加载：空闲超时和凭据变更都不会替换它。全部写入后，页面会重新读取历史。
- 已结束的子 Agent 也以同样的方式继续保存，Trace 写入后才能接着对话。
- 服务器结束时仍未写入的记录会丢失。关闭过程中会做最后一次尝试，stderr 会说明有多少条记录没有写入。
- 在这种状态下压缩上下文时，会从内存读取未写入的记录，因此交接说明是完整的。
- API：`SessionInfo.unsaved` 带有原因（`disk_full`、`no_permission`、`other`）和时间；用户通道新增事件 `session_unsaved`。
- Core：新增 `Session.unsavedTrace()` 和 `Session.onUnsavedTrace()`。磁盘拒绝写入记录时，`Writer.write` 不再抛出错误。

# `penguin session input` 会说明一次运行的结尾没有保存

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `cli`, `session`

[English](2026-12-30-poll-unsaved-end.md)

磁盘已满或无法写入时，Session 的一部分会留在内存里，等到能写入时再保存。不带 `-m` 的 `penguin session input` 读取的是磁盘上的历史，所以可能把更早一次运行的回答当作最后一次打印出来。

现在它照样打印这段文本，并在 stderr 上写明原因，退出 1。`--json` 的对象带有错误 `session_unsaved`，不含 `lastRun`。Session 保存之后请再次查看。

# Session 会等第一条 Trace 记录写入后再继续

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`, `platform`

[English](2026-12-29-whole-trace-first.md)

如果磁盘从第一条记录起就已写满，Session 看起来就像没有 Trace。继续它可能会以同一个 id 开始第二个对话。现在会拒绝并说明原因，直到磁盘能写入这些记录。

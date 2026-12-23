# `penguin session input` 会说明运行的结尾尚未保存

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`, `plugins`

[English](2026-12-23-poll-unsaved-session.md)

磁盘拒绝写入 Session 的一部分时，不带 `-m` 的 `penguin session input` 读到的历史缺少这一部分。它会把已完成的运行说成失败，或者给出更早一次运行的回答，退出码为 0。

## 细节

- 命令仍会打印它找到的最后一次回答，并在 stderr 上说明可能缺少上一次运行的结尾、原因，以及保存之后再查看。退出码为 1。
- `--json` 带有 `error`，代码为 `session_unsaved`，不含 `lastRun`。

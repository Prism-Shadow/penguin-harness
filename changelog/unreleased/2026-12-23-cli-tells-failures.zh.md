# `penguin session input` 和 `--json` 会说明哪里失败了

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `session`, `plugins`, `docs`
- **PR:** [#2417](https://github.com/Prism-Shadow/penguin-harness/pull/2417)

[English](2026-12-23-cli-tells-failures.md)

运行失败之后，不带 `-m` 的 `penguin session input` 过去会打印最后一次回答并退出 0，就像一切正常。现在它会写明原因并退出 1。`penguin run --json` 或 `penguin session input --json` 自身失败时，stdout 上有一个说明原因的对象，过去是空的。

## 细节

- 不带 `-m` 的 `penguin session input` 仍然打印最后一次回答。如果上一次运行失败或被停止，原因写在 stderr 上，退出码为 1。因 PenguinHarness 崩溃而中断的运行也算在内。带 `--json` 时，空闲的 Session 会加上 `lastRun`（`completed`、`failed` 或 `aborted`），后两种还会加上 `error`。`status` 仍为 `idle`。
- 命令自身失败时（例如 Session 正忙，或 PenguinHarness 已经不在），`--json` 会打印 `status: "failed"` 和 `error: {code, message}`。退出码仍为 1，stderr 不变。命令开始之前就被拒绝的选项或取值（例如 `--timeout abc`）仍然只写到 stderr。
- 服务器有回答但拒绝时（例如没有这个 Session，或 token 不对），命令会立即结束，并给出服务器自己的说明和代码。过去它会重试五次，再说连接已断开。
- 消息一旦开始发送，只有这条消息本身被拒绝才算 `failed`。除此之外的任何错误，例如连接断开（`connection_lost`），或发往另一台机器的途中出错，`status` 都为 `unknown`，因为运行可能仍在继续。
- `penguin-orchestration` Skill 说明了这两点，因此 Agent 不会把失败运行旁边的文本当作完整的回答，也不会重复发送消息。

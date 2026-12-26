# Session 会得知它交给另一个 Session 的子 Agent 的工作如何结束

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `docs`

[English](2026-12-23-sender-hears-end.md)

Session 可以用 `input_subagent` 向另一个 Session 的子 Agent 发送 Prompt。如果子 Agent 随后等待审批，或者用时超过这次调用，发送方只会得知它仍在运行，此后再无消息。现在，发送方会收到一条 `[background_task_done]` 消息，带有子 Agent 的最后一次回答，与它自己的子 Agent 相同，且只有一次。

## 细节

- 有人停止了子 Agent 或删除了它的 Session 时，消息写明 `stopped`；失败时写明 `failed` 和原因。发送方自己停止的轮次不会报告给它。
- 有两种情况不会有消息：Prompt 加入了已在进行的一轮，或者服务器在这一轮结束前重启。此时发送方可以用 `input_subagent` 读取结果。
- 子 Agent 所属的 Session 仍然不会收到消息：这项工作不是它要求的。
- 等待这条消息的发送方会保持加载，直到收到为止。
- 后台工作运行期间修改了 Project 的模型时，它的报告同样会送达。此前这份报告会丢失。

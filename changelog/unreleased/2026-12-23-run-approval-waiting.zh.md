# `penguin run` 和 `penguin session input` 离开等待审批的 Task 时会说明

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `session`, `server`, `plugins`, `docs`
- **PR:** [#2417](https://github.com/Prism-Shadow/penguin-harness/pull/2417), [#2385](https://github.com/Prism-Shadow/penguin-harness/pull/2385)

[English](2026-12-23-run-approval-waiting.md)

`penguin run` 和 `penguin session input` 可能离开一个正在等待审批的 Task 而退出 0，没有任何说明，例如 `--timeout` 到时。现在，这种情况下它们退出 3，并写明用哪条命令查看问题并回答：`penguin chat --resume <session_id>`。

## 细节

- 退出 3 适用于等待过的命令：`--timeout` 到时，不带 `-m` 的 `penguin session input`，以及没有终端时向已在运行的 Session 发送消息之后。最后一种情况过去退出 1。带 `--json` 时，`pendingApprovals` 是正在等待的调用数，`error.code` 是 `approval_waiting`。
- `--background` 和 `--timeout 0` 不等待，所以退出 0。如果已有调用在等待，它们会在 stderr 上打印同一条命令，`--json` 中有 `pendingApprovals`。
- 如果 Session 会询问，但还没有调用在等待，则退出 0，同样打印这条命令，`--json` 中有 `mayWaitForApproval: true`。
- `penguin run --approve always-ask` 在自己的输入上询问。如果那里没有人回答，过去 `--timeout`、运行结束和服务器断开都不会结束命令，现在都会，服务器断开时退出 1。程序通过管道回答并保持管道打开时，命令也不再停住。`--json` 下，询问打印到 stderr，因此 stdout 只有 JSON 对象。
- 打印的命令在本机任何终端里都能用。数据根目录不是默认位置时，它会带上 `PENGUIN_HOME`；指定过服务器时，它会带上 `--server`。如果 token 只在 `PENGUIN_API_TOKEN` 里（例如服务器在另一台机器上），这一行会说明那里也要设置它。
- 因为 Project 的模式会询问，`penguin run --background` 不启动任何内容时，`--json` 也会把这个错误打印到 stdout。
- `penguin session ls` 把正在等待的 Session 显示为「等待审批」。
- `--help` 和 `penguin-orchestration` Skill 说明了退出码 3，因此启动其他 Agent 的 Agent 会把问题转告用户，而不是当作失败。

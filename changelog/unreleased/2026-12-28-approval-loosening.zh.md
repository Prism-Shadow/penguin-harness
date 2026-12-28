# 只有用户能放宽对话的审批模式

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `library/auth`, `packages/server`, `library/machine`, `library/organization`, `packages/cli`
- **PR:** [#2577](https://github.com/Prism-Shadow/penguin-harness/pull/2577)
- **Breaking:** yes

[English](2026-12-28-approval-loosening.md)

- Agent 不能再从自己的 shell 里放宽对话的审批模式。本机 API token 可以设更严的模式或重复当前模式；调宽则以 `403` `human_required` 拒绝，请求里的内容都不写入。由严到宽为 `deny-all`、`always-ask`、`read-only`、`allow-all`。
- 另一台机器上的对话，以及组织的审批模式，同样适用这条规则。
- `penguin run --session … --approve` 与 `penguin chat --resume … --approve` 用 `penguin auth login` 或 `penguin auth token` 保存的登录来调宽模式。

## 兼容性

- 用本机 API token 调宽已有 Session 模式的脚本，现在会得到 `403`。在服务器所在的机器上为 CLI 登录一次，或在应用里修改模式。
- `--server` 指向另一台机器时，CLI 没有可用于此的登录：请在应用里修改模式。
- 为新 Session 选择模式与以前一样。

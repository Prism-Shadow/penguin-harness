# 只有用户能放宽沙盒和新对话的默认值

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/project`, `library/machine`, `packages/server`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Breaking:** yes

[English](2026-12-30-sandbox-and-defaults-loosening.md)

- Agent 不能再用本机 API token 放宽已有对话的沙盒。文件访问更多或网络更开放，都以 `403` `human_required` 拒绝，即使另一项收紧了也一样；请求里的内容都不写入。收紧沙盒、重复当前设置仍然可以。
- Agent 不能再把 Project 新对话起始的审批模式调宽；清除这一项会让新对话更宽时，也不能清除。调严仍然可以。
- 另一台机器上的对话与 Project 同样适用这两条规则。

## 兼容性

- 用本机 API token 放宽 Session 的沙盒，或调宽 Project 的 `chat-defaults` 的脚本，现在会得到 `403`。请在应用里修改，或以人的登录发出请求。
- 应用、桌面端、Penguin Remote 与 `penguin` CLI 照常工作。

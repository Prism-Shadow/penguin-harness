# CLI：修复 stdin EOF 后审批提示挂死并保持 `--json` 标准输出纯净

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `cli`, `session`
- **PR:** [#2220](https://github.com/Prism-Shadow/penguin-harness/pull/2220)

[English](2026-12-14-cli-approval-eof-and-json-stdout.md)

修复了无头运行与 `--json` 模式下 CLI 工具调用审批的两处缺陷。`library/session/src/cli/approval.ts` 中的 `promptApproval` 在输入流已结束或已关闭时会立即返回 `"deny"`，并在等待期间输入流关闭时同样返回 `"deny"`，避免非交互 stdin 在同一轮收到第二次 `approval_request` 时因不会再次触发 `end` 事件而永久挂起。`penguin run --json` 与 `penguin session input -m ... --json` 现将审批提示输出到 `process.stderr`，即使触发命令策略或手动审批请求，也能保持 `process.stdout` 为合法 JSON。

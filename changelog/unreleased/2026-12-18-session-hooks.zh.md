# 可选启用的 Codex 风格 Session 钩子

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `amsp`, `core`, `server`, `cli`, `docs`
- **PR:** [#2303](https://github.com/Prism-Shadow/penguin-harness/pull/2303)

[English](2026-12-18-session-hooks.md)

新增可选启用的 Codex 风格 Session 钩子与 Penguin 生命周期扩展，同时保持原有钩子包行为不变。

## 细节

- 新命令钩子默认关闭，执行前必须经过显式审阅并按带作用域的内容哈希授权。
- 在原始 Trace 工具输出旁持久化记录模型可见投影，恢复回放时直接复用，无需重跑历史钩子。

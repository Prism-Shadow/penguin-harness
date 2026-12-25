# 可选启用的 Codex 风格 Session 钩子

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `amsp`, `core`, `server`, `cli`, `docs`
- **PR:** [#2303](https://github.com/Prism-Shadow/penguin-harness/pull/2303)

[English](2026-12-18-session-hooks.md)

新增可选启用的 Codex 风格 Session 钩子（12 个 Codex 事件与 6 个 Penguin 新增事件，共用同一套配置与 SDK/宿主 API），同时保持 Goal、Plan 等原有钩子包行为不变。

## 细节

- 通过 `createAgent({ sessionEvents })` 与宿主回调 `AgentAssembly.sessionEvents` 提供 Session 钩子接入；`PermissionRequest` 控制手动审批决策，参数改写统一由 `PreToolUse` 处理。
- 扩展 `PluginLibraryModule.hooks`，支持钩子包在嵌套 `hooks` 映射中声明新的命名事件，其命令相对已安装钩子包目录运行，且安装不会隐式授予执行权限。
- 新 Session 钩子默认关闭，执行前需按带作用域的 SHA-256 精确授权；审阅模式（`PENGUIN_SESSION_HOOK_GRANTS=review`）仅在事件命中时记录授权 ID 且不执行钩子。
- 在不可变的原始 Trace 输出旁记录 `ToolResultTransform` 的模型可见投影（`hook_projection`），恢复回放时直接复用，无需重跑历史钩子。

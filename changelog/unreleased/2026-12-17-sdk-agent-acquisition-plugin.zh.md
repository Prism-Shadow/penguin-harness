# 在会话创建与恢复路径中注入 SDK Agent 获取能力

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/session`, `library/platform`, `server`
- **PR:** [#2242](https://github.com/Prism-Shadow/penguin-harness/pull/2242)

[English](2026-12-17-sdk-agent-acquisition-plugin.md)

将新建会话与冷恢复会话对既有 Agent 的获取路径统一改为通过 `@prismshadow/penguin-library-session` 的 `./plugin` 入口注入 `SdkAgentAcquisition` 能力。

## 细节

- 为 `@prismshadow/penguin-library-session` 导出 `./plugin`，使服务器与 Setting 一并发现该插件，并在会话创建与冷恢复路径间共享同一宿主绑定打开器。
- 打开既有 Agent 时不再作为副作用初始化缺失状态：当 Agent 目录或 `system_config.yaml` 不存在时返回 HTTP `404`（`agent_not_found`）并跳过工作区切换重试，无效配置或文件系统错误仍直接抛出。

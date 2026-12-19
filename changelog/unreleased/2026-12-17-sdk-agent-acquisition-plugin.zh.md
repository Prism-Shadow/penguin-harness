# 在会话创建与恢复路径中注入 SDK Agent 获取能力

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `core`, `library/session`, `library/platform`, `server`
- **PR:** [#2242](https://github.com/Prism-Shadow/penguin-harness/pull/2242)

[English](2026-12-17-sdk-agent-acquisition-plugin.md)

将新建会话与冷恢复会话对既有 Agent 的获取路径统一改为通过 `@prismshadow/penguin-library-session` 的 `./plugin` 入口注入基于目录的 `SdkAgentAcquisition` 能力。

## 细节

- 为 `@prismshadow/penguin-library-session` 导出 `./plugin`，通过 `SdkAgentAcquisition.openExisting(agentDir, options)` 返回精简结构化会话契约（`SessionCreator`、`SessionResumer`、`OpenedSdkAgent`）。
- 将按目录打开的 `Agent` 实例权威绑定到已解析目录，覆盖上下文重读、压缩、vault/skills/hooks/memory/schedules、Trace、scratchpad 与临时工作区路径；宿主身份与磁盘位置分离，宿主侧 Trace 查找复用同一已解析目录。
- 将宿主 Project 配置改为按需读取回调（`projectConfig: () => loadConfig(projectId)`），使每次 `SessionService.createSession` 与无 Trace 的 `switchTo` 基于同一次 `ProjectConfig` 快照完成决策，避免并发创建互相覆盖配置并保留配置读取错误。
- 打开既有 Agent 时不再作为副作用初始化缺失状态：当 Agent 目录或 `system_config.yaml` 不存在时返回 HTTP `404`（`agent_not_found`）并跳过工作区切换重试，无效配置或文件系统错误仍直接抛出。

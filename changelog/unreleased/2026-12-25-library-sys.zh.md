# 抽离时钟原语至 library/sys 并统一全仓 Clock 实现

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/sys`, `library`, `server`, `plugins/browser-automation`
- **PR:** [#2503](https://github.com/Prism-Shadow/penguin-harness/pull/2503)

[English](2026-12-25-library-sys.md)

将可注入墙钟契约（`Clock`）、默认实现（`SystemClock`）、共享无状态实例（`systemClock`）及模块封装（`SysModule`）抽离至独立的 L1 基础包 `@prismshadow/penguin-library-sys`，并将全仓各领域库中重复声明的时钟端口、自定义 `Clock` 类型与零散的 `now` 回调统一迁移至 `@prismshadow/penguin-library-sys`。

## 细节

- 新增 `library/sys`，导出 `Clock`、`SystemClock`、`systemClock` 与 `SysModule`，生产依赖仅包含 `@prismshadow/penguin-core`，并同步更新 `tsconfig.workspace.json`、`packages/server/tsconfig.json`、`packages/server/tsup.config.ts` 与 `packages/server/vitest.config.ts`。
- 移除各库重复定义的抽象时钟端口（`library/http` 的 `Clock` 与 `PluginClock`、`library/agent` 的 `SnapshotClock`、`library/auth` 的 `AuthClock`、`library/messaging` 的 `MessagingClock`、`library/observability` 的 `UsageClock`、`library/trace` 的 `HarnessHistoryClock`）及 `packages/server/src/hmr/capabilities.ts` 中重复的 `SystemClock` 类，改为从 `@prismshadow/penguin-library-sys` 重导出。
- 移除 `library/plugin/src/registry.ts` 中重名的 `export type Clock = () => number`，将 `SyncClock`（`library/machine`）、`PrefixOps`（`library/plugin`）与 `PaceClock`（`plugins/browser-automation/src/server/paced.ts`）统一基于 `Clock` 扩展或组合（`library/auth` 的 `SeedWait` 保持公开毫秒契约并默认经 `systemClock` 取时），将 `agent`、`http`、`machine`、`messaging`、`model`、`organization`、`platform`、`plugin`、`project`、`session`、`setting`、`terminal`、`trace`、`workbench` 与 `workspace` 中的可注入 `now` 回调统一为 `Clock`，并将 `scheduleRoutes` / `projectScheduleRoutes`（`library/session`、`packages/server`）接入注入 `Clock`，使定时任务校验、状态与 `nextFireAt` 读取与 `Scheduler` 保持一致。

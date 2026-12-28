# 抽取分级进程日志到 library/log 并支持接线期自动归属

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/log`, `core`, `library/toolchain`, `library/plugin`, `server`
- **PR:** [#2507](https://github.com/Prism-Shadow/penguin-harness/pull/2507)
- **Breaking:** yes — `Log.line(text)` 替换为 `Log.debug(text)`、`Log.info(text)`、`Log.warn(text)` 与 `Log.error(text)`。

[English](2026-12-25-library-log.md)

将可注入进程日志契约（`Log`）、默认控制台组件（`ConsoleLog`）、测试替身辅助函数（`sinkLog`）与模块封装（`LogModule`）抽取到独立的 L1 包 `@prismshadow/penguin-library-log`，将 `Log` 扩展为四个级别（`debug`、`info`、`warn`、`error`），并在内核模块接线期引入消费方归属绑定，使输出行自动携带对齐级别标签与插件/组件目标并支持按目标过滤（`PENGUIN_LOG`）。

## 细节

- 新增仅依赖 `@prismshadow/penguin-core` 的 `library/log`，移除重复的 `*Log` 端口（`library/http` 中的 `Log` 与 `PluginLog`、`library/agent` 中的 `SnapshotLog`、`library/project` 中的 `IdSuggestLog`、`library/trace` 中的 `HarnessHistoryLog`）及 `packages/server/src/hmr/capabilities.ts` 中重复的 `ConsoleLog`，并从 `@prismshadow/penguin-library-log` 重导出 `Log` 与 `ConsoleLog`。
- 在 `@prismshadow/penguin-core/kernel` 中新增运行时子树 `plugin` 标签继承与可选的按消费方派生生命周期钩子 `resolveFor(alias, consumer)`，在 `library/toolchain` 静态接口投影中忽略 `resolveFor`，并在 `library/plugin/src/loader.ts` 中为动态加载的插件根节点附加 `plugin` 名称。
- 在 `ConsoleLog` 中实现格式化行输出（`DEBUG`/`INFO `/`WARN `/`ERROR` + `[target]`）、stdout/stderr 分流与 `PENGUIN_LOG` 按目标级别过滤（含 `off` 静默），并将 `library/`、`packages/server/` 与 `plugins/` 中的 `Log.line(...)` 调用与测试替身迁移至 `debug`/`info`/`warn`/`error` 与 `sinkLog`。

## 兼容性

基于旧版单方法 `penguin#Log`（`line(text: string): void`）编译的外部插件在接口校验阶段会报错，需要改用 `debug`、`info`、`warn` 或 `error` 并重新构建以适配新契约。

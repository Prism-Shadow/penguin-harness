# 共用测试基座、库级 lift chain 与 `pek test` 入口

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `packages/testing`, `library/toolchain`, `packages/server`, `packages/web`, `library`
- **PR:** [#2653](https://github.com/Prism-Shadow/penguin-harness/pull/2653)

[English](2027-01-02-test-lift-setup.md)

## 细节

- 新增私有工作区包 `@prismshadow/penguin-testing`，提供基于 `@Module()` + `@Bind("<env>")` 的 lift chain 组合（`TestHostModule`、`composeLiftChain`、`sortDomainsTopologically`、`collectEdgeReplacements`、`withEnv`）、共用系统边沿替身（`lazyTempRoot`、`makeTempRoot`、`removeTempRoot`、`canCreateSymlink`、`fakeFetch`、`stubFetch`、`jsonResponse`、`fetchFailed`、`SseParser`、`manualClock`、`switchTimeZone`、`waitFor`、`setupLibraryHost`），以及动态生成的 `serverWorkspaceAliases()`。
- 在 `library/toolchain` 中新增 `pek test` 子命令：宿主包（`packages/server`、`packages/web`）以 `"test": "pek test"` 作为入口；`pek test library/<name>` 可运行该库相关的 Node、server 和 web 测试切片；在 `library/*` 目录内无参调用 `pek test` 会以退出码 2 拒绝。
- 为 27 个 library 与 `packages/desktop` 新增 `test/testing.ts`（`<Domain>TestModule`），为 14 个带 web 模块的 library 新增 `test/web-testing.ts`（`<Domain>WebTestModule`），并建立 `packages/server/test/testing.ts`（`ServerTestMain`）和 `packages/web/test/testing.ts`（`WebTestMain`），按拓扑序连接并把跨库系统边沿替换归还给各自库（`AuthTestModule`、`PlatformTestModule`、`PluginTestModule`、`MessagingTestModule`）。
- 用 `serverWorkspaceAliases()` 替代 `packages/server/vitest.config.ts` 中的手工 workspace alias 列表，并去重各库与 server 测试 helper 中的共用边沿工具，保持现有集成与单元测试文件不变。
- 在 Harness Map 中登记 `packages/testing`，并将 `packages/docs/map/budgets.json` 的 `packages` 上限从 16 调整至 17。
- 更新 `library/toolchain/test/penguin-kit.test.ts`，在 `build`、`size`、`docs` 之外加入新的 `test` 子命令断言。

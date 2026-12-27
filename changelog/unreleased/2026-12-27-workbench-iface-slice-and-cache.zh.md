# 按需切取 Workbench 宿主接口并缓存已通过编译器验证的接口检查

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `library/workbench`, `server`
- **PR:** [#2553](https://github.com/Prism-Shadow/penguin-harness/pull/2553)

[English](2026-12-27-workbench-iface-slice-and-cache.md)

此前 `WorkbenchPlatformTableProvider` 在启动阶段会逐项校验服务端整份 `ifaces.json` 中的全部接口声明，且 `WorkbenchService` 每次加载 Workbench 时都会在 `checkIfaces` 内重建 TypeScript 编译器实例，未读回核对 `.harness/harness.json`。此次将 `WorkbenchPlatformTableProvider` 改为按需惰性提取并校验从 `penguin#WorkbenchHost`、`penguin#WorkbenchMain` 与 `penguin.server#WebShell.slots.sessionTabs` 可达的 `$ref` 和 `iface` 闭合切片（当清单引用其他宿主接口时再按需补齐），并生成仅针对该切片的 SHA-256 哈希。同一进程中某组渲染后的 `[WorkbenchHost, WorkbenchMain]` 声明一旦通过 `checkIfaces` 校验，后续加载在 `.harness/harness.json` 命中切片哈希且 `.harness/ifaces.json` 渲染结果一致时即跳过重复的 `ts.createProgram`；遇到哈希不匹配、声明内容变更、`.harness/ifaces.json` 中的旧版遗留键或额外清单接口键时，仍回退执行完整的编译器检查。

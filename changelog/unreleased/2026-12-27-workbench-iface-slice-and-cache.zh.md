# 按需切取 Workbench 宿主接口并缓存已通过编译器验证的接口检查

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `library/workbench`, `server`
- **PR:** [#2553](https://github.com/Prism-Shadow/penguin-harness/pull/2553)

[English](2026-12-27-workbench-iface-slice-and-cache.md)

此前 `WorkbenchPlatformTableProvider` 直接向 `WorkbenchService` 提供服务端整份 `ifaces.json` 接口表（携带随任意服务端接口变更而改变的整表哈希），且 `WorkbenchService` 每次加载 Workbench 时都会在 `checkIfaces` 内新建 TypeScript `Program`，未读回核对 `.harness/harness.json`。此次将 `WorkbenchPlatformTableProvider` 改为按需惰性切取从 `penguin#WorkbenchHost`、`penguin#WorkbenchMain` 与 `penguin.server#WebShell.slots.sessionTabs` 可达的 `iface` 和 `$ref` 闭合切片（涵盖保留接口上的插槽 `$ref` 与 `slot.code` 依赖，在清单引用额外宿主接口时按需扩展，并在接口或插槽包含 `renderDts` 无法解析的表达式时回退至无哈希完整接口表），并生成仅针对该切片的 SHA-256 哈希。同一进程与同一 TypeScript 版本下，某组渲染声明与有序检查问题一旦通过 `checkIfaces` 校验，后续加载在 `.harness/harness.json` 命中切片哈希且 `.harness/ifaces.json` 对所查根接口渲染出相同声明时即跳过重复的 `ts.createProgram`；遇到哈希不匹配（含切片前的旧 `.harness/harness.json`）、渲染声明变更、检查问题列表变更、`.harness/ifaces.json` 中的旧版 `@prismshadow/penguin-server#` 键或额外清单接口引用时，仍回退执行 `checkIfaces`。

# 将 Setting 打包为插件并改为基于声明包的接口键

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/setting`, `library/plugin`, `library/toolchain`, `server`, `core`
- **PR:** [#2241](https://github.com/Prism-Shadow/penguin-harness/pull/2241)
- **Breaking:** yes — 接口键改为按声明包归属生成，受影响的既有生成清单需要重新构建。

[English](2026-12-17-setting-plugin-and-declaration-interface-keys.md)

将 `@prismshadow/penguin-library-setting` 打包为经由共享服务器插件加载器加载的插件，并将接口键改为严格按契约声明所在包生成。

## 细节

- 通过 `./plugin` 导出 Setting，使共享插件加载器可从服务器依赖中直接发现并加载它，即使未打开任何 Project 也会生效。
- 接口命名空间改为归属声明包（第一方库为 `penguin#*`，服务器声明为 `penguin.server#*`，其余包保持 `<pkg>#*`），并在发布的服务器类型声明中保留该归属，不引入运行时别名表。

## 兼容性

- 仅包含旧接口键的生成清单受影响，需使用更新后的工具链重新构建（仓库内执行 `pnpm gen:ifaces` 与 `pnpm build`，外部插件使用更新后的 `penguin-kit` 与 `@prismshadow/penguin-server` 类型声明），并将手写的 Workbench 键更新为 `penguin#WorkbenchHost`、`penguin#WorkbenchMain` 与 `penguin.server#WebShell`。
- 在 0.3.0 之前，`workbench-compat.ts` 仅在内存中为旧版 `@prismshadow/penguin-server#WorkbenchHost` 与 `WorkbenchMain` 键提供只读转换，不改写磁盘文件（见[向后兼容](2026-12-17-backward-compatibility.zh.md)）。

# 从包入口加载内置 library

- **Date:** 2026-12-18
- **Type:** refactor
- **Scope:** `library`, `server`
- **PR:** [#2425](https://github.com/Prism-Shadow/penguin-harness/pull/2425)

[English](2026-12-18-library-plugin.md)

将 Setting、Db、Workspace 等 21 个内置 library 拆成独立打包的插件。Server 从每个包的 ESM 默认导出加载插件。同一个包仍可提供具名导出，无需单独的 `./plugin` 入口。

例如，`DbModule` 复用 host 打开的 SQLite 连接，应用其他模块贡献的 schema。将 Db 作为插件加载不会创建第二个数据库。

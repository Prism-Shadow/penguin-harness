# 浏览器和站点清单读取同一份 Workbench 文件

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/workbench`, `library/toolchain`, `packages/server`, `packages/cli`

[English](2026-12-31-workbench-site.md)

Workbench 通过只读站点提供页面、编译后的 JavaScript、页面 SDK 和共享样式。浏览器按路径读取单个文件。站点清单不包含后端代码、API、类型声明或私有数据。

Toolchain 监听源码变化，在 Workbench 切换到新版本前检查后端和 TSX 页面。Kit 可以直接打开不含 TypeScript 源码的成品包。

应用中心显示当前 Workbench 服务的加载错误，不再通过 `.build/status.json` 跨重启保留。

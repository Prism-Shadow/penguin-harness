# 用 `WorkbenchFs` 读取和列出 Workbench 页面文件

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/sys`, `library/workbench`, `library/toolchain`, `packages/server`, `packages/cli`

[English](2026-12-31-workbench-fs.md)

Workbench 通过只读的 `WorkbenchFs` 使用 `@prismshadow/penguin-library-sys/files` 的磁盘或内存实现提供页面、编译后的 JavaScript、页面 SDK 和共享样式。浏览器按路径读取单个文件。文件列表不包含后端代码、API、类型声明或私有数据。

Workbench 监听目录变化，切换到新版本前由 Toolchain 检查后端和 TSX 页面。Kit 可以直接打开不含 TypeScript 源码的成品包。

应用中心显示当前 Workbench 服务的加载错误，不再通过 `.build/status.json` 跨重启保留。

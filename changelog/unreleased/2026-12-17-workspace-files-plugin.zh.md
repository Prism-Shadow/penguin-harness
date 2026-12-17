# 由工作区插件提供文件操作

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/workspace`, `server`

[English](2026-12-17-workspace-files-plugin.md)

将 `WorkspaceFiles` 的实现移出服务器包，更新插件即可更换文件操作逻辑，无需重启服务器。在桌面上显示文件、签发预览令牌仍由服务器负责。

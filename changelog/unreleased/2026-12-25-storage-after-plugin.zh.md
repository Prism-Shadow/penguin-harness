# 启用或停用插件后，存储占用会重新测量

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `storage`

[English](2026-12-25-storage-after-plugin.md)

此前启用或停用带服务端部分的插件后，存储页面在服务端重启之前不再显示占用大小。现在会照常测量。

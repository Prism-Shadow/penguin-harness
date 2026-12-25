# 启用或停用插件后，「存储空间」页面仍会测量占用大小

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `storage`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2487](https://github.com/Prism-Shadow/penguin-harness/pull/2487)

[English](2026-12-25-storage-after-plugin.md)

此前，启用或停用带服务端部分的插件后，设置里的「存储空间」页面不再显示任何占用大小，直到重启服务端。现在更改插件后，页面照常测量。

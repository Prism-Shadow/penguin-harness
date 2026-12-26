# 构建不再偶尔丢失一条样式

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `scripts`, `web`, `ui`, `docs`, `landing`

[English](2026-12-23-stylesheet-keeps-every-rule.md)

大约每 150 次构建，就有一次会少一条样式，例如深色模式下输入框的背景，而且没有任何提示。原因是压缩样式表的 [Lightning CSS](https://github.com/parcel-bundler/lightningcss/issues/1235) 偶尔会丢掉一条规则。现在每份样式表都会在两个独立的进程里各压缩一次，两次结果相同才会采用。结果不同时，构建会指出缺了哪一部分并重试；始终没有两次相同，构建就会失败。

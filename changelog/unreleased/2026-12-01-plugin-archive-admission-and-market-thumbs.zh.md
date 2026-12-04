# 插件归档准入与市场缩略图回退

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `server`
- **PR:** [#1997](https://github.com/Prism-Shadow/penguin-harness/pull/1997)

[English](2026-12-01-plugin-archive-admission-and-market-thumbs.md)

插件归档上传补齐了内置模块保护与跨热替换并发互斥，并确保纯库插件在插件库中可见且不被误归类为项目服务端模块。

## 细节

- 拒绝与内置服务端模块重名的归档上传，返回 `409 plugin_shipped`。
- 在路由热替换之间保持同包上传互斥，并发重复上传返回 `409 plugin_busy`。
- 纯库插件归档不再写入项目模块表，同时在市场封面 `-640.webp` 缩略图缺失时回退到原图，避免 404 裂图。

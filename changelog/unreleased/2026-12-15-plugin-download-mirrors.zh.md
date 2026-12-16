# 插件下载默认启用 npm 和 GitHub 镜像

- **Date:** 2026-12-15
- **Type:** fix
- **Scope:** `plugin`, `server`
- **PR:** [#2267](https://github.com/Prism-Shadow/penguin-harness/pull/2267)

[English](2026-12-15-plugin-download-mirrors.md)

插件市场请求目录失败或响应过慢时，会自动尝试备用地址。官方索引先尝试项目的 GitHub Pages 副本，再尝试 GitHub 下载代理。npm 官方源无法连接时，公开包可通过 npmmirror 下载。

已保存的镜像列表保留原顺序。旧版清空过镜像的用户会跟随新默认值。要只使用原地址，请在「设置 → 插件 → 插件源」中清空镜像列表并保存。

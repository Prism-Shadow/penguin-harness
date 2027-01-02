# 工作台站点每次发布都有独立链接

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `library/workbench`
- **PR:** [#2601](https://github.com/Prism-Shadow/penguin-harness/pull/2601)

[English](2026-12-27-published-sites.md)

通过配置的 `SiteHost` 插件发布工作台静态站点：每次发布生成独立版本链接，支持列出已发布版本与按版本撤回。工作台可按需提供 `WorkbenchSiteBuilder` 生成静态目录，发布与撤回后会非阻塞通知 `WorkbenchMain.handle`。

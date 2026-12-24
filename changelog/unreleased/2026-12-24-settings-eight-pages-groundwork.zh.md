# 为八页的新设置打好基础

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `web`, `library/setting`

[English](2026-12-24-settings-eight-pages-groundwork.md)

- 新增下一版设置的八个页面，每页一个文件夹，都在 `library/setting/src/web/pages`。它们藏在构建时的常量 `VITE_NEW_SETTINGS` 后面，现在的设置外观和用法不变。
- 新增一张表 `packages/web/src/lib/settings-map.ts`，写明现在的每个设置地址在八页里通向哪里。链接、搜索和浏览器历史都读这张表。
- 搜索结果或链接指向多层折叠里的一行时，外面的每一层都会打开。

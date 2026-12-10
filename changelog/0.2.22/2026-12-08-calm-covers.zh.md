# 每个插件同一种素净封面（可选用截图封面）；官网插件目录改为带分类标签的卡片

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `ui`, `web`, `landing`, `server`
- **PR:** [#2073](https://github.com/Prism-Shadow/penguin-harness/pull/2073)

[English](2026-12-08-calm-covers.md)

Web App 插件市场与公开站点的插件封面改为由页面绘制的统一封面：主题的一块纯净底色（每套主题浅色为淡中性色、深色为深中性色），正中一个圆角图块，上面是插件图标。按插件散列的色相、底纹、角上的产品标志与市场文档的封面图片都已去掉，一排封面只有图标不同，第三方插件与内置插件看起来一样。单色线条图标按周围墨色绘制，位图图标铺满图块，没有图标的插件显示插件字形。截图仍在插件详情中显示。

界面确有特色的插件可以改用截图封面：市场文档新增 `coverShot`，以 `src` 指明该条目自己的一张截图（必须是插件界面的真实截图，不能是美术图），API 以 `art.coverShot` 返回。截图铺满同一个内嵌圆角框，顶部对齐、带一圈细边；卡片用缩略图，详情页与官网插件页用原图；加载失败时改显示图标图块。内嵌文档为 Bento Slides、A2UI、Agent Company 与 Browser Automation 选用了截图封面。

构建不再随附内置插件的封面图片：删除 `library/plugin/src/market-covers/`、提供它们的模块，以及服务端、桌面端与热推送构建中的复制步骤；`scripts/sync-market-assets.mjs` 只复制市场文档。服务端不再在 `/api/plugins/market` 中返回 `cover`，内嵌的 `builtin-market.json` 也已去掉它；仍带 `cover` 的市场文档照常可用（见[向后兼容说明](2026-12-08-backward-compatibility.zh.md)）。

公开站点的插件目录只用卡片模式：控件只有一行分类标签与搜索框，去掉分面、排序与「卡片 / 列表」切换。每张卡片上部是内嵌的封面，其下为名称、一行简介、至多两个标签，再一行淡色的作者与版本。

# 内置浏览器：起始页显示各网站自己的图标

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `browser`, `web`, `ui`, `docs`
- **PR:** [#2159](https://github.com/Prism-Shadow/penguin-harness/pull/2159)

[English](2026-12-11-browser-start-page-site-icons.md)

新标签页起始页上的快捷入口（谷歌、必应、百度、GitHub、Stack Overflow、维基百科）现在显示各网站自己的图标，不再是通用字形。

- 图标由服务端从网站本身读取：依次尝试网站首页声明的图标（`<link rel="icon">`、`shortcut icon`、`apple-touch-icon`），最后是 `/favicon.ico`，只接受内容确为图片的应答。只联系起始页列出的网站，走服务端的代理设置，从不使用第三方图标服务。
- 新增路由 `GET /api/builtin-browser/site-icons/:site`（限管理员）返回图标本身。图标保存在 `<root>/builtin-browser/site-icons/`，每周更新一次；没有取到图标的网站一小时内不再去问；页面把应答缓存一天。
- 取不到图标的网站仍显示表示其用途的字形（搜索、代码、问答、百科）。
- 图标在所有主题与明暗模式下都衬一块白底，深色图标在深色面板上依然清晰。白底是 `@prismshadow/penguin-ui` 新增的 Token `--ui-icon-plate`（对应工具类 `bg-icon-plate`），各内置主题都设为白色。

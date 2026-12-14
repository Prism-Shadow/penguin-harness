# 站点导航栏：品牌名改用 Sora SemiBold，浅色为海军蓝

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `ui`, `landing`, `docs`
- **PR:** [#2156](https://github.com/Prism-Shadow/penguin-harness/pull/2156)

[English](2026-12-11-site-header-sora.md)

落地页、文档站与画廊顶部导航栏中的「PenguinHarness」改为与标志套件一致的排印。

- 品牌名以 **Sora SemiBold（600）** 排印、字距 −0.02em，浅色主题为海军蓝 `#0b2963`，深色主题沿用站点墨色 `#f0f0f0`。标志图形、导航栏其余部分与站点其余文字不变，仍用系统字体栈。
- 字体自托管在 `@prismshadow/penguin-ui`（`src/fonts/sora/`）：一个只含品牌名字形的 1,720 字节 WOFF2，由 `scripts/build-sora-brand.py` 从固定 google/fonts 提交中的 Sora 可变字体切出，与标志套件取自同一个 600 字重实例。字体旁附 Sora 的 SIL OFL 1.1 许可全文，Web App 的致谢页也列出了它。落地页与文档站把它内嵌在样式表中，不从任何第三方主机加载。
- 字体加载期间品牌名宽度不变，旁边的导航链接不会移动。

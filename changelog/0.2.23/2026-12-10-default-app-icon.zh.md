# 更好看的默认应用图标

- **Date:** 2026-12-10
- **Type:** feature
- **Scope:** `ui`
- **PR:** [#2131](https://github.com/Prism-Shadow/penguin-harness/pull/2131)

[English](2026-12-10-default-app-icon.md)

没有自带图形的应用改用新的默认图标，包括第三方工作台、Agent 编写的工作台，以及自带图标不是单色 SVG 的插件应用。新图标是一扇应用窗口：蓝色窗框，标题栏上有三个点；白色窗面里有一条浅色侧栏、一张黄色卡片和一行文字。原先的默认图标是空白图标的模板，即灰色方块上的参考圆与四角引线。应用中心的图块、左栏的圆形图标，以及「+」菜单、浮动球和停靠栏里不带底板的字形，都改画这扇窗口。代码层面，各图标集的线性字形 `ICONS.appTemplate` 改名为 `ICONS.appLayout`。

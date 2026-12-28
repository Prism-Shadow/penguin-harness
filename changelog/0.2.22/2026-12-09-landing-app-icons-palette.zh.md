# 首页的应用中心示意图按产品现在的样式绘制应用图标

- **Date:** 2026-12-09
- **Type:** fix
- **Scope:** `landing`
- **PR:** [#2092](https://github.com/Prism-Shadow/penguin-harness/pull/2092)

[English](2026-12-09-landing-app-icons-palette.md)

首页的应用中心示意图，以及 Harness OS 与 RSI 两节复用的应用图标，改用 [#2097](https://github.com/Prism-Shadow/penguin-harness/pull/2097) 的产品全彩应用图标，不再是旧的双色字形底板。

- 产品自带的应用（模型库、插件市场、机器管理、成本中心、终端、浏览器、自进化工作台、AI PPT、图像工作室、客服工作台）显示各自的全彩图标（`AppTileIcon`）。
- 演示中由 Agent 构建的应用以其线性图标以白色画在按其名称选定的饱和底板上，与产品绘制第三方单色图标的方式相同。
- 公开站点不加载应用的主题，示意图因此按默认主题在亮色与暗色下声明图标投下的阴影；图标的颜色是它自己的。

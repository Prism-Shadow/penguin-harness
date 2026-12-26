# 组件库站点与 PenguinHarness 外观一致

- **Date:** 2026-12-26
- **Type:** fix
- **Scope:** `packages/kit-site`

[English](2026-12-26-kit-site-product-look.md)

Penguin Kit 站点原先用 kit 不加主题的外观展示所有组件，字体、颜色、圆角和间距都与 Web App 不同。现在改用应用默认的「白领」主题，浅色和深色都一致。

## 细节

- 页头新增主题菜单，可在 PenguinHarness 的外观和仅 kit 之间切换。选择会被记住，所有内嵌预览同步切换，也可以用 `?look=kit` 或 `?look=product` 直接链接。
- 「设计 Token」和「密度与间距」页显示当前外观的实际尺寸。写有像素尺寸的页面会注明那是 kit 自身的尺寸。
- 「颜色」页的色板可以按 OKLCH、hex 或 RGB 复制两种外观的值，并补上了区分种类的颜色。
- 「安装」页说明了如何让项目用上 PenguinHarness 的外观。
- 画廊的对比图换成了当前应用的新截图。
- 新增检查 `check:look`：在浅色和深色下比较站点与 Web App 的设计 Token，并列出每个不同的 Token。它随站点测试一起运行。

# 放在绘图区外的图例

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `kit`

[English](2026-12-25-kit-chart-key.md)

`ChartKey` 是单独成列表的图例。图表不是用 Recharts 画的也能用，条目换成几行都不会碰到坐标轴。

## 细节

- `items` 列出图例条目，`shape: "dash"` 表示虚线。
- 传入 `onItemEnter` 和 `onItemLeave` 后，指针和键盘都能高亮一个条目，`activeKey` 让其余条目变淡，和 `ChartLegendContent` 一样。
- `ChartSwatch` 只是条目前的标记，用在工具提示行里。

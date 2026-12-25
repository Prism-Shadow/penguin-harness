# 跟得上的柱状图

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `kit`

[English](2026-12-25-kit-chart-bar.md)

`ChartBar` 就是 Recharts 的 `Bar`，只是每个系列画成一条路径。30 天、五种颜色的图表，宽度变化一次约需 5 毫秒，之前约需 22 毫秒，画面不变。

## 细节

- 属性与 `Bar` 相同，工具提示、图例、键盘操作和 `useChartTween` 都保留。
- 如果每根柱子需要自己的元素（`Cell`、`LabelList`、`shape` 等），就像 `Bar` 一样逐根绘制。

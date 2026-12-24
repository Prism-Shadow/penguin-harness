# A legend outside the plot

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `kit`

[中文版](2026-12-25-kit-chart-key.zh.md)

`ChartKey` is a chart's legend as a list of its own. It works beside a chart that isn't Recharts', and its entries may wrap to any number of lines without meeting the axis.

## Details

- `items` name the entries. `shape: "dash"` stands for a dashed line.
- With `onItemEnter` and `onItemLeave`, pointer and keyboard light an entry, and `activeKey` fades the others, as in `ChartLegendContent`.
- `ChartSwatch` is the mark alone, for a tooltip row.

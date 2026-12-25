# Bars that keep up

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `kit`

[中文版](2026-12-25-kit-chart-bar.zh.md)

`ChartBar` is Recharts' `Bar` drawn as one path for each series. A chart of 30 days in five colors takes about 5 ms for a new width, down from about 22 ms, and looks the same.

## Details

- It takes `Bar`'s props and keeps the tooltip, the legend, the keyboard and `useChartTween`.
- Where each bar needs its own element (`Cell`, `LabelList`, `shape` and others), it draws bar by bar as `Bar` does.

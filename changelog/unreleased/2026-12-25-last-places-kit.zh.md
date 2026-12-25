# 最后一批手写控件改用组件库

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `session`, `organization`, `observability`, `trace`, `web`

[English](2026-12-25-last-places-kit.md)

日历、频道、成本中心、Trace、命令面板和对话里的控件，不再改动组件库部件的尺寸、内边距和边框。

## 细节

- 触屏上，命令面板的标签和按钮高 40 px，与其他地方一致；此前是 44 px。
- 部分按钮改用组件库自己的内边距，宽度有几像素的变化。

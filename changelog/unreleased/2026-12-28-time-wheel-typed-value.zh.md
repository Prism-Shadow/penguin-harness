# 选择器刚打开时输入的时间不再丢失

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2581](https://github.com/Prism-Shadow/penguin-harness/pull/2581)

[English](2026-12-28-time-wheel-typed-value.md)

时间选择器和日期时间选择器打开后的瞬间，在滚轮上键入的小时或分钟会保留下来。此前滚轮可能转回打开时的时间，定时任务便以那个时间保存。再键入滚轮上已有的小时或分钟（如 13:05 时键入 13），也不会再停在第一位数字上。

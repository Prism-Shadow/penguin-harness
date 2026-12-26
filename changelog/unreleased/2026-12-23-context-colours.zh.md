# 上下文面板用颜色区分各类内容

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `library/session`, `kit`, `library/observability`, `library/trace`, `plugins/storage`, `web`, `docs`

[English](2026-12-23-context-colours.md)

上下文面板给每类内容一种自己的颜色，此前六类内容只是同一种蓝色的深浅。横条代表压缩开始前的全部空间，所有百分比都按这段空间计算，各部分加起来就是顶部的数字，并新增一行显示剩余空间。压缩阈值改为一行带菜单的设置，取代横条上的虚线标记；选择新的大小后，仍会先确认再修改 Agent。

成本中心、Trace 时间线、存储设置和 Mermaid 饼图也用同一组颜色区分种类。

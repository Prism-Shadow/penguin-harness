# Agent 面板用树形列表显示子 Agent

- **Date:** 2026-12-25
- **Type:** improvement
- **Scope:** `web`, `session`, `kit`

[English](2026-12-25-subagents-as-tree.md)

Agent 面板现在用正常字号的列表显示谁启动了谁，不再是一张会不断缩小的图。有十个子 Agent 时，不用放大也能看清每一个的任务、用时和状态。

## 细节

- 同一个 Agent 的多个子 Agent 以任务命名。
- 列表较长时可以滚动，也可以用方向键移动，按 Enter 打开当前这一个。
- 图不再缩小，缩放按钮随之移除。
- 组件库的 `SubagentTreeRow` 可以放 `SubagentChipDescription`，放不下时先截断它，再截断名字。
- 组件库的 `Tree` 可以传 `foldable={false}`，让树始终展开；在 `SubagentTree` 里输入字母可以跳到对应的一行。

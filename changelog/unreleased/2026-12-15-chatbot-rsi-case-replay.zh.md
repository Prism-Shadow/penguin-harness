# 对照 Chatbot-RSI 修改代码前后的回复

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `packages/landing`
- **PR:** [#2252](https://github.com/Prism-Shadow/penguin-harness/pull/2252)

[English](2026-12-15-chatbot-rsi-case-replay.md)

更新了 Chatbot-RSI 中英文博客，读者可以切换题组，对照第 34 轮和第 35 轮程序对同一段对话的回复。

## 从错题到修复

以多 Agent 自动研究为主线重构中英文正文，追溯追问规则让五组题两问均通过的过程，并新增交互对照，将第 6 轮被零回归拦下、第 9 轮自我修正的复习计划题，与溜过门禁的泡茶水温抢答放在一起比较。

## 复现实验

补充了 432 道对话题的构成图、得分曲线的拐点与平台标记，为逐轮回放阶梯图加入悬浮预览交互，并将全流程提示词和四个阶段的分步提示词整合进复现实验章节。

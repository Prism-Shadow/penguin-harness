# 对照 Chatbot-RSI 修改代码前后的回复

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `packages/landing`
- **PR:** [#2252](https://github.com/Prism-Shadow/penguin-harness/pull/2252)

[English](2026-12-15-chatbot-rsi-case-replay.md)

更新了 Chatbot-RSI 中英文博客，读者可以切换题组，对照第 34 轮和第 35 轮程序对同一段对话的回复。

## 从错题到修复

追溯了追问规则让五组题两问均通过的过程，区分了本轮指派的两组错题和事后回放的三组题。展示了控制器如何把第 6 轮的失分记录带入第 9 轮常识问答任务。

## 复现实验

补充了 432 道对话题的构成图和得分曲线的读法，并将全流程提示词和四个阶段的分步提示词放到了实验方法开头。

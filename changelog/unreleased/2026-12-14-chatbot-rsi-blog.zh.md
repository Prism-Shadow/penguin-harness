# 在 PenguinHarness 博客中逐轮回放 Chatbot-RSI 实验

- **Date:** 2026-12-14
- **Type:** feature
- **Scope:** `packages/landing`
- **PR:** [#2232](https://github.com/Prism-Shadow/penguin-harness/pull/2232)

[English](2026-12-14-chatbot-rsi-blog.md)

新增了[Chatbot-RSI 实验](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi)的中英文文章，记录了 6 个编码 Agent 如何经过 34 轮迭代构建离线中文对话机器人。文章对比了开发时用于筛选版本的得分和实验结束后测得的验证集、测试集得分。

## 逐轮回放

将迭代流程图和两张得分曲线图联动起来，覆盖初始版在内的 35 个记录点。回放区分了每轮的候选版和实际进入下一轮的保留版。第 6 轮的候选版虽然净增 4 道通过题，却答错了 1 道此前已通过的题，因此沿用了上一版。

## 交互图表

新增了 8 张交互图表，并保留了原图链接。读者可以切换评分指标、按题型比较得分，也可以改变对话中的条件，观察机器人的回复如何变化。

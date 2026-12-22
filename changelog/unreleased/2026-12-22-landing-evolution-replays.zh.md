# 首页可以回放自进化模式的真实运行

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2357](https://github.com/Prism-Shadow/penguin-harness/pull/2357)

[English](2026-12-22-landing-evolution-replays.md)

首页在 RSI 一节之后新增一节，回放自进化模式的真实运行：发出的消息、Agent 的进度短句、回答，以及由应用自身渲染器绘制的进化卡片。访客可以在四个日常任务中选择。只显示有当前语言录制的案例；一个录制都没有时，这一节不出现。

## 细节

- 回放在进入屏幕后播放一次，可以暂停、重播和滚动；减少动态效果时直接显示完整对话。
- 渲染器和录制数据在这一节接近屏幕时才加载；回放窗口大小固定，页面不会移动。
- `packages/landing/scripts/record-evolution.ts` 从一次运行的 `EVOLVE.json` 和 Trace 生成录制。它只略去工具调用和等待时间，不改文字和数字；文字里出现主目录路径、邮箱或密钥，或报告中的分数与运行不一致时，它会停下。
- 把录制放上页面需要 `--checked`，写明最终回答是怎样与已知答案核对的。

# 首页说明 RSI Loop 是什么

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2516](https://github.com/Prism-Shadow/penguin-harness/pull/2516)

[English](2026-12-25-landing-rsi-loop.md)

首屏下方新增一节，说明 RSI Loop 自进化是什么：初版、打分、改进、重考、升级。宽屏上五步在一条闭合的环线上：从第一步到最后一步是实线，回到第一步是虚线，因为下一次要等用户交来下一件工作才开始。中间画出最后一步的两个出口：Agent 升级到下一个版本，或保持原来的版本。手机上五步自上而下排列。

## 细节

- 每一步都留有位置，写一次真实运行在这一步的结果。页面按案例顺序，取第一个有这种录制且语言相同的案例。现在还没有，所以只显示五个步骤。
- `packages/landing/scripts/record-evolution.ts` 从运行自己的 `EVOLVE.json` 取这些数字，写进录制的 `steps`。
- 这一节进入屏幕时，强调色从第一步走到最后一步，只走一次；减少动态效果时直接显示完成的画面。
- 这一节链接到RSI Loop 的文档页；步骤上有真实运行时，也链接到运行的回放。

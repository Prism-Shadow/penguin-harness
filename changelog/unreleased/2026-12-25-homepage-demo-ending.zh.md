# 首页演示重新能播放到最后

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `landing`, `ui-gallery`
- **PR:** [#2536](https://github.com/Prism-Shadow/penguin-harness/pull/2536)

[English](2026-12-25-homepage-demo-ending.md)

桌面端首页顶部的演示停在分数曲线，按钮一直显示「停止演示」。最后一幕用的是半页拖放区域，它已在 [#1815](https://github.com/Prism-Shadow/penguin-harness/pull/1815) 中移除。

## 细节

- 最后一幕改用产品现在的做法：打开对话，再把运行中的自进化工作台从侧边栏拖到对话右侧的停靠区。
- 演示结束后，按钮恢复为「播放演示」，应用保持结束时的画面；手机上也一样。
- 应用里不再有的步骤会让演示就地结束：一般等 30 秒，自进化那一轮本身等 90 秒。

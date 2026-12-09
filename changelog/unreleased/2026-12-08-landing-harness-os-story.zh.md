# 官网首页展示 Harness OS 与内置的 RSI 算法

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#1951](https://github.com/Prism-Shadow/penguin-harness/pull/1951)

[English](2026-12-08-landing-harness-os-story.md)

官网首页新增两节取自新宣传片的内容，首屏副标题换成产品的定位句，其余各节保持原样。

## 细节

- 首屏副标题改为「PenguinHarness 是会持续成长的 Harness OS，无论是编码 Agent 还是运营 Agent，都在一套框架里调度和进化。」
- 首屏目录中自进化算法的数量改为 20+，与 RSI 一节所说的「数十种」一致。
- 应用中心之后新增一节，展示一套 Harness OS 调度所有 Harness：散装 Harness 各自因故障停下（请求限流、Token 额度耗尽、CPU 占满、端口冲突）；对照之下，Harness OS 调度器先列出传统 OS 调度的对象（CPU、内存）与 Harness OS 调度的对象（模型 Token、Agent Memory），再在每日 Token 限额内按优先级从同一个队列运行编码 Agent 与运营 Agent，所有应用共享同一份记忆。
- 自进化工作台之后新增一节，展示内置的 RSI 算法：六个应用的得分一起上升，每个应用连到 PenguinHarness，PenguinHarness 再连到十个 RSI 工具包。文案说明内置数十种 RSI 算法、延续 LlamaFactory 的思路、一句话启动且单次不到 2 美元，以及群体自进化。
- 两幅示意图只在进入视野时播放，减少动态效果时直接显示播放完的画面；版式随页面宽度调整，手机上也能完整显示。

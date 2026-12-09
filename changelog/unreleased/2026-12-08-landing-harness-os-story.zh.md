# 官网首页换上更短的首屏标语，并回答三个问题

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#1951](https://github.com/Prism-Shadow/penguin-harness/pull/1951)

[English](2026-12-08-landing-harness-os-story.md)

首屏换成一句带成本说法的短标语。其后首页按顺序回答三个问题，每个问题一节，内容取自新宣传片或现有的应用中心；其余各节保持原样。

## 细节

- 首屏标语改为「Agent 应用的统一自进化底座，成本降低几十倍」，为普通文本；下方评测一节测得的成本是 OpenAI Codex 与 Claude Code 的 1/35 至 1/70。
- 首屏目录中自进化算法的数量改为 20+，与 RSI 一节所说的「数十种」一致。
- 三节都以访客的问题开头，下面是一句简短的回答、至多两行补充和一幅示意图：
  - 「Agent 应用越装越多，管不过来？」由新增的 Harness OS 一节回答：散装 Harness 各自因故障停下（请求限流、Token 额度耗尽、CPU 占满、端口冲突）；对照之下，Harness OS 调度器先列出传统 OS 调度的对象（CPU、内存）与 Harness OS 调度的对象（模型 Token、Agent Memory），再在每日 Token 限额内按优先级从同一个队列运行编码 Agent 与运营 Agent，所有应用共享同一份记忆。
  - 「Agent 效果不够好？」由新增的 RSI 一节回答：六个应用的得分一起上升，每个应用连到 PenguinHarness，PenguinHarness 再连到十个 RSI 工具包。文案说明内置数十种 RSI 算法、一句话启动、不到 2 美元，并延续 LlamaFactory 的思路。
  - 「想要一个自己的 Agent 应用？」由应用中心一节回答（从首屏之后移到这里）：一句话生成应用，热更新即时生效，还能分享到应用市场。
- 三个问题之后各节的标题改为技术要点：「内置多 Agent 自进化工作台」「极其轻量的 Agent 架构设计」「Agent 各个组件快速集成」「成本只要几十分之一」「在真实企业场景已经落地」「一键安装桌面版客户端」「加入社区，一起探索自进化的未来」。应用中心一节的回答改为「一句话生成 Agent 应用，支持热更新」。
- 中英文的浏览器标签和分享标题改为「PenguinHarness - Self-Evolving Harness OS for RSI」。
- 两幅新示意图只在进入视野时播放，减少动态效果时直接显示播放完的画面；版式随页面宽度调整，手机上也能完整显示。

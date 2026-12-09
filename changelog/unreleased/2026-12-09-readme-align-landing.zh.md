# README 与官网对齐，并列出当前模型

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `docs`
- **PR:** [#2098](https://github.com/Prism-Shadow/penguin-harness/pull/2098)

[English](2026-12-09-readme-align-landing.md)

`README.md` 与 `README.zh.md` 按改版后的官网首页重写：定位、三个问题和各小节与官网一致，顺序相同。

## 细节

- 页首沿用官网首屏：「从许愿式编程到许愿式调优」、标语「Agent 应用的统一自进化底座，成本降低几十倍」，以及首屏的 1000+ 模型、20+ 自进化算法与 20+ 评估集。起始页截图换成应用中心。
- 官网的三个问题成为三节：一个 Harness OS 共享 Token 与记忆、Agent 自我进化、一句话生成 Agent 应用并支持热更新（法务审阅演示移到这一节）。
- 新增各节按官网顺序排列：内置多 Agent 自进化工作台（工具包表、Benchmark 与决策 Agent 演示）、极其轻量的 Agent 架构设计（AMSP、Penguin SDK、Agent State）、Agent 各个组件快速集成（能力网格与内置插件库）、使用官网数据的成本对比、两个生产落地案例，以及社区一节。
- 安装一节以官网的一键安装桌面版开头；CLI 与 SDK、路线图、参与开发、贡献者、引用和协议保留。
- 支持的模型表列出 GPT 6.1、Claude 5.5、Gemini 4、Grok 4.7、Qwen 4 Max、DeepSeek V4.1、Kimi K3.1、GLM 5.4、MiniMax M4 和 Hy4，每个模型附上内置目录中提供它的全部服务商分组。MiMo v2.6 移出该表。

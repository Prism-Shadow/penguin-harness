# README 精简，以宣传片开篇，并列出当前模型

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `docs`
- **PR:** [#2098](https://github.com/Prism-Shadow/penguin-harness/pull/2098)

[English](2026-12-09-readme-align-landing.md)

`README.md` 与 `README.zh.md` 参照 MMSP README 的结构重写，篇幅不到原来的一半，并采用官网的标语。

## 细节

- 页首依次为标题、一行徽章、语言切换、加粗的官网标语、一句说明，以及指向文档、下载页、RFC、本仓库编码 Agent Skill 和社区的几行入口。
- 页首下方放 v10 宣传片的封面（`assets/readme/promo-poster-{en,zh}.jpg`，片尾帧加播放标记），链接到对应语言的 720p 版本，并附上发布页和另一种语言版本的链接。原有的两段演示视频移除。
- 「为什么选择 PenguinHarness？」沿用官网的三条信息：管理众多 Agent 应用的 Harness OS、开箱即用的自进化，以及一句话生成并支持热更新的 Agent 应用。
- 「功能」展示浏览器自动化、应用中心与插件市场、自进化工作台和成本对比，各配一张图，其余能力链接到对应文档。
- 支持的模型表列出 GPT 6.2、Claude 5.5、Gemini 4、Grok 4.7、Qwen 4 Max、DeepSeek V4.1、Kimi K3.1、GLM 5.4、MiniMax M4 和 Hy4，每个模型附上内置目录中提供它的全部服务商分组。
- 安装、快速开始和参与开发精简为命令本身，Docker、离线安装和 SDK 改为链接到文档。RSI 工具包表、插件表、能力网格、路线图以及 Product Hunt 与观猹徽章移除；致谢并入协议一行。
- `CONTRIBUTING.md` 注明宣传片封面的来源。

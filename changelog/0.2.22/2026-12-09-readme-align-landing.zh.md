# README 精简，以宣传片开篇，并列出当前模型

- **Date:** 2026-12-09
- **Type:** process
- **Scope:** `docs`
- **PR:** [#2098](https://github.com/Prism-Shadow/penguin-harness/pull/2098)

[English](2026-12-09-readme-align-landing.md)

`README.md` 与 `README.zh.md` 参照 MMSP README 的结构重写正文，篇幅缩短约四分之一，并采用官网的标语。

## 细节

- 居中的页首保留标志、下载按钮和各个徽章，原标语换成官网的标题行与标语，页首之后直接是宣传片。
- 页首下方直接内嵌播放 v10 宣传片：对应语言的 10 MB 以内版本（[v10-readme](https://github.com/Prism-Shadow/penguin-harness-promotion-video/releases/tag/v10-readme)）作为 GitHub 视频附件上传。原有的两段演示视频移除。
- 「为什么选择 PenguinHarness？」沿用官网的三条信息：管理众多 Agent 应用的 Harness OS、开箱即用的自进化，以及一句话生成并支持热更新的 Agent 应用。这一节以一句话介绍 Harness OS 开头。
- 「功能」以一张表开篇，列出全部功能，每项一句说明并链接到文档，从浏览器自动化、电脑操作到 Agent API、SDK 与 CLI；其后浏览器自动化、应用中心与插件市场、自进化工作台和成本对比各配一张图。
- 支持的模型表列出 GPT 6.2、Claude 5.5、Gemini 4、Grok 4.7、Qwen 4 Max、DeepSeek V4.1、Kimi K3.1、GLM 5.4、MiniMax M4 和 Hy4，每个模型附上内置目录中提供它的全部服务商分组。
- 安装、快速开始和参与开发精简为命令本身，Docker、离线安装和 SDK 改为链接到文档；参与开发一节还指向 RFC 和编码 Agent Skill。RSI 工具包表、插件表、能力网格和路线图移除。贡献者、引用、致谢、协议、维护团队和结尾一行保持原样。

# 向早于 Floe 的 Agent 提议添加它

- **Date:** 2026-12-23
- **Type:** feat
- **Scope:** `floe`, `web`, `server`
- **PR:** [#2410](https://github.com/Prism-Shadow/penguin-harness/pull/2410)

[English](2026-12-23-floe-existing-agents.md)

升级后，在 Floe 之前创建的 Agent 会在输入框上方收到一条提示，说明回复会有什么变化、会给这个 Agent 添加一个技能，可选「添加」或「暂不」。点击之前不向 Agent 写入任何内容。

## 细节

- 「添加」就是普通的插件安装，只作用于这个 Agent。在新对话页，它直接用于即将开始的对话；在已经开始的对话里，提示与完成通知都写明从下次对话开始生效。
- 「暂不」按账号记住，在每个浏览器都有效。添加 Floe，或在 Web App 里把它从该 Agent 移除，也会关闭这条提议。插件页仍可安装 Floe。
- 以下情况不显示：Agent 已有 Floe；Agent 的创建晚于 Floe 进入所属 Project；Project 关闭了该插件；输入框上方有其他提示、目标或排队消息。新用户的引导还在页面上时（`WebAppModule.firstRunGuides`），等它完成或关闭后才显示。
- 背后的插槽是 `ChatModule.pluginOffers`：预装插件给出自己的名字、技能和一句话说明，其余由对话页处理。`GET …/agents/:agentId/plugins` 返回 `newerPlugins`，即 Project 在该 Agent 创建之后才得到的预装插件。

参见[向后兼容](2026-12-23-backward-compatibility.zh.md)。

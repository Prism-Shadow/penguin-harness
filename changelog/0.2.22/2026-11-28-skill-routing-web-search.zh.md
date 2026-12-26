# Agent 查资料走网页搜索，浏览器只用于用户要求操作的网站

- **Date:** 2026-11-28
- **Type:** fix
- **Scope:** `multimodal-tools`, `browser-automation`, `docs`
- **PR:** [#1946](https://github.com/Prism-Shadow/penguin-harness/pull/1946)

[English](2026-11-28-skill-routing-web-search.md)

重写了 `multimodal-tools` 与 `browser-automation` 两个 Skill 的描述，也就是 Agent 选择 Skill 时在
Skill 列表里读到的那一行。答案取决于网上信息的问题，现在交给网页搜索和网页读取；浏览器只留给用户
要求 Agent 操作的网站。

## 细节

- `multimodal-tools`（Skill 版本 `2026.11.28.1`）：描述以网页搜索和网页读取开头，写明
  `penguin tools search` 与 `penguin tools fetch`，并要求 Agent 只要答案取决于网上的信息，就先用它们
  查，而不是凭记忆回答：新近发生或超出训练数据的内容、需要核实的事实、要找的来源、要比较的选项，或
  用户给出的网址。其余工具在一句话里交代。Skill 新增 `Look something up on the web` 一节：先搜索，再读取最能回答问题
  的一到三个结果，最后给出答案，并为每条结论附上依据的网址。
- `browser-automation`（Skill 版本 `2026.11.28.1`）：描述写明只在两种情况下使用浏览器：一是用户要求
  用浏览器，或要求在某个网站上操作（登录并逐页点击、填写表单、从自己的账号下载、抓取需要登录状态的
  页面、操作用户的 Chrome 或内置浏览器）；二是任务离不开用户的登录状态。查资料、做调研和阅读公开
  网页都交给网页搜索与网页读取。
- 文档：Skill 页面的内置插件库表格列出了 `multimodal-tools`，`browser-automation` 一行写明了 Agent
  何时使用浏览器。
- 新建的 Agent 直接装上新描述。已有的 Agent 保留已安装的副本，插件页面会把这两个插件标为**可更新**，
  直到用户更新为止。

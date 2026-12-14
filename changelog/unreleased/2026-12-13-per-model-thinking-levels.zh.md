# 思考等级选择器只列出各模型真正区分得开的等级

- **Date:** 2026-12-13
- **Type:** feat
- **Scope:** `web`, `cli`, `server`, `core`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-13-per-model-thinking-levels.md)

凡是作用于某个模型的思考等级选择器，现在都只提供该模型自己的等级，由 MMSP 按模型所走客户端实际发送的内容推导：输入框（新对话与进行中的对话）、Project 的新对话默认值、Agent 的 API 设置、员工的「设思考等级」以及工作台页面 SDK。向上游发送相同内容的几档只列一档，`none` 只在模型能关闭思考时出现。只能关闭或开启思考的模型显示为「关闭 / 开启」；可选等级不足两档的模型不显示选择器。自定义模型按其 id 和协议推导等级。Agent 设置页不绑定模型，仍提供 `low` 到 `max`。

- 已保存的等级不在模型的列表中时，显示为它在该模型上实际生效的那一档；请求仍发送已保存的等级，已保存的值不会被改写。
- 模型设置弹窗的「详细配置」新增「思考等级」：取消选中推导出的某些等级，即不再在该模型的选择器中出现（至少保留两档）。保存为模型条目上可选的 `thinking_levels`，从不改变请求；「恢复默认」会清除它，向机器下发时随条目一并下发。
- `GET /models` 的每行附 `thinking`（`derived`、`levels`、`appliesAs`）与条目自有的 `thinkingLevels`；`PUT /models` 接受 `thinkingLevels`。
- Project 的新对话默认值、`penguin run` / `chat --thinking` 与 `/thinking` 均接受 `none`。不带参数的 `/thinking` 列出当前对话模型的等级；所选等级不在模型列表中时，回执注明它实际按哪一档生效。
- 工作台页面 SDK 的 `getChatThinkingOptions(model)` 可选传入模型，答复该模型的等级；AI PPT 按每个思考控件所作用的模型向它查询。

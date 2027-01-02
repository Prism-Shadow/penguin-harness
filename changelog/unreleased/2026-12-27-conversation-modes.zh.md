# 对话模式

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `web`, `server`, `session`, `core`, `cli`
- **PR:** [#2561](https://github.com/Prism-Shadow/penguin-harness/pull/2561)

[English](2026-12-27-conversation-modes.md)

输入框的 **+** 旁边新增**对话模式**按钮。菜单列出这个对话的智能体拥有的模式，例如计划模式，每个模式一个开关，说明收在名称旁的“?”里。哪些模式开着属于这个对话，保存在服务端：刷新页面、换一台设备、在 `penguin chat` 里或经 API 发消息，用的都是同一份。

- 新对话里所有模式都是关闭的。有模式开着时，按钮填充主题色，文本上方的标签写明是哪一个；点标签上的 × 即可关闭。
- 智能体还没有的模式也在列表里，直接写明作用，带**添加**：点一下就在智能体上安装对应的插件并打开这个模式。
- Task 运行期间的改动从下一条消息起生效，菜单会说明。已在排队的消息保持发送时的模式。
- 计划模式从 **+** 菜单移到这里。更新前开着计划模式的对话，更新后是关闭的，需要重新打开。
- 卡片设了 `composerMode` 的插件就是一种模式，不论它带哪些钩子。`composerTitle` 与 `composerDescription`（及其 `Zh` 形式）给出菜单里的名称和说明。
- 卡片的 `composerExcludes` 写明与它不能同时开着的模式：打开其中一个会关闭另一个，所有客户端与 `penguin chat` 一致，双方的“?”都写明这一点。`composerStateFile` 让模式说明自己的工作仍在后台进行，停止之前不能打开另一个。
- 输入框工具栏里控件的焦点框不再被裁掉；对话较窄时，先缩短模型名称，不再截断控件。
- 归档的对话要先取消归档，才能更改模式。
- 三个时机的钩子命令都会收到 `modes`，即开着的模式的名称。
- `PATCH /api/sessions/:id` 和创建 Session 接受 `modes`，`SessionInfo` 返回它，事件 `session_modes` 通知变化。Task 请求里的 `promptHooks` 只对那一条消息代替这些模式。
- `penguin chat` 的 `/plan` 等模式命令改的是同一份列表。`penguin run` 新增可重复的 `--mode <name>`。
- 分叉沿用来源对话的模式。子智能体、不带 `--mode` 的 `penguin run`，以及由定时任务或钩子启动的 Session，一律从全部关闭开始。

旧数据和旧版服务端的情况见[向后兼容](2026-12-27-backward-compatibility.zh.md)。

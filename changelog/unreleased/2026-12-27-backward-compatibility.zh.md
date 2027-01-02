# 向后兼容

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `session`, `web`, `db`
- **PR:** [#2561](https://github.com/Prism-Shadow/penguin-harness/pull/2561)

[English](2026-12-27-backward-compatibility.md)

[对话模式](2026-12-27-conversation-modes.zh.md)如何处理此前的数据和服务端。

## 已有的对话

服务端启动时给 `sessions` 表新增 `modes` 列。已有的对话读作全部关闭，不改写任何内容。计划模式过去按对话记在浏览器里，这份记录不再读取：更新前开着计划模式的对话，更新后是关闭的，需要重新打开。旧记录留在浏览器存储里，不起作用。

## 已有的智能体

任何智能体都不改变。没有某个模式插件的智能体，可以在菜单里添加。

## 服务端较旧的机器

远程机器上的服务端若不保存模式，那里的对话不显示**对话模式**按钮。为那里的新对话选择的模式只随第一条消息生效（`library/session/src/web/chat/prompt-modes.ts` 的 `promptHooksField`）。用户无需操作，更新该机器即可。Web App 维护者可在下一个主版本移除这段回退。

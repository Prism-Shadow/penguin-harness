# 多会话模式：一个对话把每件事交给一个单独的会话

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `plugins/multi-session`, `packages/floe`, `packages/ui`, `packages/web-plugin`, `packages/cli`, `library/session`
- **PR:** [#2564](https://github.com/Prism-Shadow/penguin-harness/pull/2564)

[English](2026-12-27-multi-session-mode.md)

## 改了什么

- 新增**多会话模式**（`/multi-session`），预装在新的默认智能体上。在一个对话里开启后，智能体先问每件新事情属于哪个文件夹（一条消息里的几件事在一张表单里问完），再在那里各开一个会话。它给出链接，自己随时可以接着说话，不亲自动手。消息里已经写明文件夹的不再问。
- 回复里的**会话看板**显示这些会话的状态，分为待你处理、进行中、待检查和完成四列，并自己保持最新。每个对话只有一块；再次提到时是一行字，点它回到看板。可以在看板上停止会话、标为已检查、回答提问和接着做。
- 这样打开的会话，智能体、模型、思考等级、审批模式和沙箱都与原对话相同，不能得到更多，也不能再打开别的会话。
- 做完了、有问题还是没做成，由会话自己说明；没有说明就结束的，会被要求补一次。仍然没有说明时，看板照实显示。服务端重启后看板上仍有全部会话，并标明哪些被中断。
- 对应的命令是 `penguin worker`，包括 `ask`、`new`、`list`、`stop` 和 `report`。
- 浮冰新增 `<Sessions />`：显示本对话启动的会话，或 `ids` 列出的会话。终端和消息应用里显示为一行文字。
- 面向插件：`ChatModule.liveBlocks` 让插件的 Web 部分用实时数据画回复里的一个组件。
- 由 Agent 启动的 `penguin run` 和 `penguin session input` 不再询问审批：审批留在应用里等用户决定，命令继续等待。此前这样的命令会停在一个没人看得到的提问上，Agent 也能替用户回答。

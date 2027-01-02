# 终端里的全屏对话

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `packages/cli`, `library/session`, `packages/web`, `packages/docs`
- **PR:** [#2599](https://github.com/Prism-Shadow/penguin-harness/pull/2599), [#2613](https://github.com/Prism-Shadow/penguin-harness/pull/2613)

[English](2026-12-30-chat-full-screen.md)

`penguin chat --tui` 以全屏打开对话。Agent 工作时输入框保持在原位，工具输出可以展开和重新折叠，对话可以滚动。普通的 `penguin chat` 不变。

## 细节

- 审批会显示完整的调用，并写出其中的隐藏字符。回答方式与普通对话相同；只有整个调用都显示在屏幕上时，直接按 Enter 才会批准。窗口太矮、放不下问题时不接受回答。
- subagent 在运行结束后继续工作时，它的审批也会询问。
- 没有发出的消息会回到输入框。
- 输入和输出没有终端时，命令会给出提示，并以状态码 1 退出。
- CLI 的依赖中增加了 `@earendil-works/pi-tui`，只在使用 `--tui` 时加载。
- `penguin chat` 背后的对话部分从命令文件移至 `packages/cli/src/chat-session.ts`。把记录整理成消息、工具调用和统计信息的代码从 Web App 移至 `library/session/src/transcript`。普通对话和 Web App 的行为不变。

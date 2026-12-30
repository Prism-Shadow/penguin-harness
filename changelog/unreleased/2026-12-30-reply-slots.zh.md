# 允许插件绘制 Agent 的回复

- **Date:** 2026-12-30
- **Type:** feat
- **Scope:** `library/session`, `library/messaging`, `library/trace`, `packages/web-plugin`, `packages/web`, `packages/ui`, `packages/server`, `packages/cli`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-30-reply-slots.md)

- **Web App。** 插件可以通过新的插槽 `ChatModule.replyRenderers` 绘制每一条助手回复（包括其中的普通文字），流式输出期间和结束之后都由它绘制。插件能知道读者可以回答哪一条回复，可以把文字填入输入框，并得到每条回复在页面重新加载后仍保持不变的名称。运行时加载的插件同样可以使用该插槽。复制、朗读和大纲使用插件给出的文本形式。
- **命令行与消息渠道。** 服务端模块可以通过 `ReplyTextModule.plain` 给出回复的文本形式，也支持逐段给出。在 Session 的消息接口和流接口上加 `?replies=plain`，即可得到这种形式的回复；`penguin run`、`input` 和 `log` 的显示使用它，`--json` 仍输出原文。
- **没有这类插件时**，回复依然可读：行首的标签会被略去，其中的文字保留；如果回复的某一部分需要插件才能显示，应用会给出提示。

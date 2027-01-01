# 消息只发送一次，途中输入的文字会留下

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2447](https://github.com/Prism-Shadow/penguin-harness/pull/2447)

[English](2026-12-23-message-sent-once.md)

发出消息后，如果在服务器回应之前切换到别的 Project 再切回来，这条消息会又出现在输入框里，再按一次回车就发了两遍。现在会等前一条发出去，之后输入框清空。如果没有发出去，文字会留着，可以再发。

按回车之后继续输入的文字，原来会在服务器收到消息时一起消失。现在只有这条消息自己的文字离开输入框。在新对话里，之后输入的内容会跟到打开的对话中。

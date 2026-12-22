# 加载途中离开的对话，回来时已经就绪

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `session`

[English](2026-12-23-conversation-left-while-loading.md)

以前在侧边栏里快速切换时，对话已经加载的内容会被丢弃，再回来只能从空白页重新加载。现在，最近三个这样离开的对话会在后台继续加载，回来时立即打开。

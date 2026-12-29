# 模型还没有回答时，会话里会说明正在等待

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2346](https://github.com/Prism-Shadow/penguin-harness/pull/2346)

[English](2026-12-22-waiting-for-the-answer.md)

消息一发出，回答将出现的位置就有一行「等待回答」，五秒后还会显示已等待多久。此前模型沉默时，有时长达半分钟，唯一的迹象是标题旁小小的「运行中」。

## 细节

- 回答的第一部分在同一次更新里取代这一行，上方的文字不会移动。
- 在漫长的等待中途打开会话，显示的是从消息发出起的完整时长。
- 已有其他内容说明状况时不显示这一行：工具正在运行、正在连接工具服务、正在重试。

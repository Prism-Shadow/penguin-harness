# 修改模型设置后，仍可回答后台子 Agent 的审批请求

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `session`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2426](https://github.com/Prism-Shadow/penguin-harness/pull/2426)

[English](2026-12-23-replaced-runtime-asks.md)

保存 Project 的模型设置后，Session 会在下一条消息时重新加载，而它的后台子 Agent 会继续工作。如果子 Agent 随后需要审批，Session 并不知道这个请求：任何回答都无法送达子 Agent，它会一直等待，直到有人将它停止。现在，这个请求属于该 Session，回答会送达。未回答的请求也不再推迟设置的生效：下一条消息就会使用新设置。

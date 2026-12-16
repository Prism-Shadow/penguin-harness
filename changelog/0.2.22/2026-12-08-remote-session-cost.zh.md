# 远程机器上的对话显示该机器计入的费用

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2081](https://github.com/Prism-Shadow/penguin-harness/pull/2081)

[English](2026-12-08-remote-session-cost.md)

在远程机器上运行的对话，页头费用现在以该机器记录并计价的数字为准，与在那台机器上运行 `penguin cost` 的结果一致。此前页头向本服务端读取该 Session 的用量，而本服务端并不记录远程机器上 Session 的用量，页头便一直显示自己按存储价格累计的估算。遇到按时段计价的价格（如 DeepSeek 的闲时半价），估算约为实际账单的两倍。详情弹层里的 Token 分项与费用构成同样改为从该机器读取。

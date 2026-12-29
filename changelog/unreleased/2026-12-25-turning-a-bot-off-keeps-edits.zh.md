# 停用机器人时，保留还没保存的修改

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `messaging`, `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2494](https://github.com/Prism-Shadow/penguin-harness/pull/2494)

[English](2026-12-25-turning-a-bot-off-keeps-edits.md)

以前在远程控制里停用机器人，还没保存的修改会全部丢失，比如新密钥、地址或回复方式。现在只会断开连接，修改会保留，点「保存」即可生效。

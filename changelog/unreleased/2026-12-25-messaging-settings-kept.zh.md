# 远程控制里的机器人设置不再打断连接，也不再丢失

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `messaging`, `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2486](https://github.com/Prism-Shadow/penguin-harness/pull/2486), [#2493](https://github.com/Prism-Shadow/penguin-harness/pull/2493), [#2494](https://github.com/Prism-Shadow/penguin-harness/pull/2494)

[English](2026-12-25-messaging-settings-kept.md)

- 保存回复选项不再断开正在运行的机器人，只有凭证变化才会重启。回复选项和以前一样，从下一条回复开始生效。
- 用 QQ 或微信扫码之前改过的回复选项会保留，点「保存」即可生效。以前，扫码完成后改动会被还原。
- 停用机器人只会断开连接。还没保存的新密钥、地址和回复选项会留在表单里，点「保存」即可生效。以前，这些修改会全部丢失。

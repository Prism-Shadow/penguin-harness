# 上一条消息还在发送时写的新消息不再缺字

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/session`

[English](2026-12-24-next-message-stays-whole.md)

修复了新消息开头几个字丢失的问题。发送“go”后，如果在服务器回应之前清空输入框，改写“google the error”，等“go”发出后，框里就只剩下“ogle the error”。现在重新写的内容会原样保留。接在刚发送的消息后面继续输入的内容，仍会留给下一条消息。

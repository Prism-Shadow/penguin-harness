# 在两台设备的「新建对话」里输入的文字不再互相清除

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `auth`, `workspace`, `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2497](https://github.com/Prism-Shadow/penguin-harness/pull/2497)

[English](2026-12-25-new-chat-draft-two-devices.md)

同一账号在两台设备上打开「新建对话」时，在其中一台发送消息或输入文字，另一台上尚未发送的文字现在会保留。此前这些文字会从账号中消失，刷新页面后就没有了。

## 细节

- 账号中存有另一台设备尚未发送的文字时，你在「新建对话」里输入的内容会留在当前浏览器，刷新后仍在。那些文字发送或删除后，半分钟内即可在其他设备上看到。
- `PATCH /api/me/drafts` 新增可选字段 `browser`（写入方浏览器的标识）和 `read`（它已读过的其他浏览器「新建对话」草稿的版本）；返回 `200` 和 `{kept}`，列出文字未写入的草稿，此前返回 `204`。不带 `browser` 的请求仍会写入所有草稿。

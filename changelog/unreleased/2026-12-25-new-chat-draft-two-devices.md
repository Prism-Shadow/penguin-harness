# Words typed in New chat on two devices no longer erase each other

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `auth`, `workspace`, `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2497](https://github.com/Prism-Shadow/penguin-harness/pull/2497)

[中文版](2026-12-25-new-chat-draft-two-devices.zh.md)

With New chat open on two devices of one account, unsent words on one of them now stay when the other one sends a message or types there. Before, they disappeared from the account and were gone after a reload.

## Details

- While the account holds another device's unsent words, what you type in New chat stays in this browser, also after a reload. It reaches your other devices within half a minute after those words are sent or removed.
- `PATCH /api/me/drafts` takes an optional `browser`, a name for the browser that writes, and `read`, the revisions of other browsers' New chat drafts it has read. It answers `200` with `{kept}`, the drafts whose words it didn't write; it answered `204` before. A request without `browser` writes every draft as before.

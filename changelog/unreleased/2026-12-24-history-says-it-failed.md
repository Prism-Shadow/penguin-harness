# A chat whose messages can't be read says so

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `session`

[中文版](2026-12-24-history-says-it-failed.zh.md)

When the server answered the request for a chat's messages with an error, the chat showed grey bars for good. After about three seconds it now says that the messages couldn't be loaded and offers Retry. It also asks again by itself, so the messages appear once the server answers.

Messages already on screen stay readable when a later read of them fails: one line above them says that the latest ones couldn't be loaded, with Retry, until they are there. What came meanwhile is then in its place, once.

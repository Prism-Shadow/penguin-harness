# A message written while the last one is on its way stays whole

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/session`

[中文版](2026-12-24-next-message-stays-whole.zh.md)

Fixed a message that lost its first letters. If you sent "go", cleared the message box before the server had answered and wrote "google the error", it became "ogle the error" when "go" had gone. Now what you write anew stays as you wrote it. What you type behind a message you just sent is still kept for the next one.

Fixed words that vanished between two conversations. If you sent a message with a Skill picked into a running reply, opened another conversation and wrote there before the server had answered, the other conversation did not keep what you wrote.

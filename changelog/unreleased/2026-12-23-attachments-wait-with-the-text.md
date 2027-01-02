# Unsent attachments stay when you switch to another conversation

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `library/session`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2386](https://github.com/Prism-Shadow/penguin-harness/pull/2386)

[中文版](2026-12-23-attachments-wait-with-the-text.zh.md)

Attaching a file in one conversation, opening another and coming back left the text in the input box but dropped the file without a word. Attachments now wait with the unsent text: files, pictures and audio clips, an upload still running (it carries on) and one that failed (it can still be retried).

## Details

- An upload still running in one conversation does not hold up the uploads of another.
- An attachment that waited for a day is uploaded again when its conversation is opened or the message is sent, since the server drops unused uploads after a day.
- Deleting the conversation, here or in another window, drops what was waiting in it.

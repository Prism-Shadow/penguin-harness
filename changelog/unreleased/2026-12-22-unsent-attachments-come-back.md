# Attachments of an unsent message come back after a reload

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2338](https://github.com/Prism-Shadow/penguin-harness/pull/2338)

[中文版](2026-12-22-unsent-attachments-come-back.zh.md)

Reloading the page or restarting the app kept the text of an unsent message but dropped its pictures and files without a word. They now come back with the text, in a conversation, in a new chat and in a parked draft.

## Details

- The files are kept in this browser, not in the account, so they are not on your other devices. They are kept for 30 days and up to 512 MB in all, the oldest going first.
- A file that another window with the same draft has already sent, or that the server has dropped since, is uploaded again when you send the message. It used to be refused as no longer on the server.
- A file that can't be brought back stays in the message under its name, with a note to attach it again.
- They are deleted when the message is sent, when you remove them, when the draft or the conversation is deleted, and when you sign out.

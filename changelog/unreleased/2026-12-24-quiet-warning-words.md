# Warnings are readable in light mode

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `plugins`

[中文版](2026-12-24-quiet-warning-words.zh.md)

Warning texts such as "Request failed, please try again later" were orange on white and hard to read. The words are now quiet grey, and only the icon beside them keeps the orange.

## Details

- This covers a failed plugin download or install, unsaved and changed files, the "new messages" line in a channel, the number of waiting approvals, a machine's connection and a protocol that could not be detected.
- On a model's card the speed is grey too; the clock and the lightning bolt show whether it is fast or slow.
- Password fields show their focus ring again, and a side panel opened by a link no longer draws a blue line round itself.
- The ticket panel and the harness history have no line under their title until you scroll.

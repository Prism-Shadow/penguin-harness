# A problem report masks more kinds of keys

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `ui`

[中文版](2026-12-25-report-masks-more.zh.md)

The **Report a problem** dialog now masks more kinds of keys, passwords and personal details before it shows you the text. Commit hashes, checksums and ordinary words after "key:" or "token:" are no longer masked, so the error stays readable. A very long line no longer freezes the window.

As before, read the text in the dialog before you send it: a short secret with no name beside it can't be recognized.

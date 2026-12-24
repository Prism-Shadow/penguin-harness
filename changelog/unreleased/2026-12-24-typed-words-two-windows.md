# Text typed while a second window opens is no longer lost

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-24-typed-words-two-windows.zh.md)

An unsent message typed in one window while another window of the app was still opening could disappear, or fall back to its older text, at the next reload. A window that opens now leaves alone what was typed in another window of the same browser in the meantime, and settings changed there in the meantime are kept too. The list of edits that the account does not have yet now keeps the entries of every open window.

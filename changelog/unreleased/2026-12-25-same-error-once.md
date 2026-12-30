# The same error twice is one message

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-25-same-error-once.zh.md)

An error that comes again while its message still stands in the corner of the window no longer piles up a second one. The message stays, and its time starts anew.

## Details

- For pages written with the kit: this holds for `toast.error` and `toast.add` with `type: "error"`, when title and description are the same text and the call gives no `id`.

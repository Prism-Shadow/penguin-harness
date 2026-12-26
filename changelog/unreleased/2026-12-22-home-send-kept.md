# What you write while the first message is on its way stays

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `web`

[中文版](2026-12-22-home-send-kept.zh.md)

Text typed and files attached on the home page after pressing Enter were deleted once the first message went out. Now only the message leaves, and the rest is in the new conversation's composer.

## Details

- If the page was left meanwhile, the rest stays in New chat, or in the draft it was parked as.
- The composer of an open conversation keeps what is written while a message is on its way too.
- If the sent part itself is edited before the message is out, the whole text stays: nothing can tell which words are new.

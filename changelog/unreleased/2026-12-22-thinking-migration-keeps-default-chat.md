# The thinking-level migration no longer overwrites a `default_chat` it cannot read

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2334](https://github.com/Prism-Shadow/penguin-harness/pull/2334)

[中文版](2026-12-22-thinking-migration-keeps-default-chat.zh.md)

On the first start after an upgrade from 0.2.22 or earlier, the thinking-level migration wrote a new `[default_chat]` block over a `default_chat` that was not a table, such as `default_chat = "always-ask"`, a date or `[[default_chat]]`. An approval mode in it was lost without a word, and new Sessions started on `allow-all`. The migration now leaves such a value as it is, and migrates the rest of the Project.

## Details

- A Project whose block was overwritten before keeps the new block. Set its approval mode again in the Project settings.

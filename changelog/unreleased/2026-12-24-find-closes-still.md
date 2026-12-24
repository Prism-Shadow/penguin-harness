# Closing find inside a long group of steps keeps your place

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `session`

[中文版](2026-12-24-find-closes-still.zh.md)

Find opens a folded group of steps to show a result in it. When you close find in the middle of a long group, the group folds and what comes after it stays where it is on screen, until the group's title is in view. Before, the conversation could jump by several screens first and then come back.

## Details

- The same holds near the end of a conversation, where too little text is left below the group.

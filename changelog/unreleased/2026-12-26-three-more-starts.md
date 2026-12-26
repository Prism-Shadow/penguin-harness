# Agents can begin an app from a board, a chat or a settings page

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `agent-development`, `kit-site`

[中文版](2026-12-26-three-more-starts.zh.md)

When you ask an Agent for an app, it copies a finished small one and changes it. There are three more to begin from. The board has cards that you move from column to column by hand or with the keyboard, with colored labels, a filter and undo. The chat is a conversation with an Agent inside the app: you see the answer while it is written, can stop it or ask again, and keep several conversations in a list. The third is an app with settings of its own, which says what is wrong with a value and asks before unsaved changes are lost.

In the list that Agents begin from, each order now has a kind with its own icon and color.

## Details

- The starts are `board`, `chat` and `settings`; `new.mjs` takes these names, and the index that Agents read names them.
- The look at a page (`look.mjs`) recognized the kit's dialogs, and no longer reported the dimmed page behind one as hard to read.

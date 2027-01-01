# A conversation's unsent files stay when you look at another conversation

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2636](https://github.com/Prism-Shadow/penguin-harness/pull/2636)

[中文版](2027-01-01-staged-files-stay-in-their-chat.zh.md)

Files added to a conversation's input box disappeared, without a word, when you opened another conversation and came back; the typed text stayed. The files now stay too, and an upload that was running goes on while you are away.

## Details

- This began with [#2167](https://github.com/Prism-Shadow/penguin-harness/pull/2167), which dropped the files whenever the page went out of sight.
- Each conversation keeps its own files until they are sent or removed, the conversation is deleted, or the page is reloaded. Conversations with the same id on two machines stay apart.

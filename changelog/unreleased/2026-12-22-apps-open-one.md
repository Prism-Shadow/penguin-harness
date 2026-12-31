# Terminal and Browser in App Center open one with a button

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `library/session`, `web`

[中文版](2026-12-22-apps-open-one.zh.md)

With no terminal open, the Terminal app told you to go to a conversation and start one there. It now has a "New terminal" button, which opens one beside your last conversation, in that conversation's folder. The Browser app has the same.

- With no conversation yet, the button starts a new chat.
- Coming back to a tool's list of conversations no longer shows "Loading…" over it: the list stays and is brought up to date in place, with your search.
- A conversation whose terminals or pages were closed in the meantime still opens, and a message says so.
- When a tool cannot open the conversation of an address, the page says why and leads to the list.

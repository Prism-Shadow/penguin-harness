# A tool opened from a conversation joins the dock on screen

- **Date:** 2026-12-05
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2064](https://github.com/Prism-Shadow/penguin-harness/pull/2064)

[中文版](2026-12-05-remote-dock-tab-replace.zh.md)

A Session tool opened from the conversation on screen (the dock's "+" and start page, the launcher, the Shortcuts menu) docks beside that conversation's page and adds a tab to its dock. It no longer goes beside another open page of the same Session, such as the one a reload on a tool's address brings back. That page used to come on screen in its place with a dock of its own, so the conversation seemed swapped and its Files tab was gone. This affected conversations on a machine and on this server alike.

A browser test opens Terminal and then Memory this way on a conversation on a machine and on a local one, and checks that the page and its dock stay and Files stays in the strip.

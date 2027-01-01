# A conversation removed from the Temporary group stays removed after a reload

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `organization`, `web`
- **PR:** [#2632](https://github.com/Prism-Shadow/penguin-harness/pull/2632)

[中文版](2027-01-01-closed-temporary-row-stays-closed.zh.md)

In company mode, a conversation removed from the sidebar's Temporary group while it was on screen came back when the page was reloaded, also after "Close all". A reload no longer adds it. Opening the conversation again still does.

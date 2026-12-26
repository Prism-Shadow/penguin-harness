# The account row and the Project switcher rest while conversations change

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`, `project`

[中文版](2026-12-24-sidebar-foot-rests.zh.md)

Each change in the conversation list had the sidebar draw its foot (the account's row, help, the archived chats and Settings) and the Project switcher again, though nothing in them had changed. They are now drawn only when something they show changes. Where company mode is on, the switcher's menu also holds the work modes, and the switcher is still drawn each time.

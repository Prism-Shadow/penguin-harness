# Hints open only when you point at something

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-24-hints-when-pointed.zh.md)

In a narrow window, opening the sidebar showed the Project's hint over the row below, because the drawer slid under the resting mouse. Hints now wait until the pointer moves onto a control or the keyboard moves the focus to it. Scrolling a list under the mouse, or opening a dialog, no longer opens one.

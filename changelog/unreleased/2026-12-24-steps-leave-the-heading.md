# Opening a long run in a narrow window is faster

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `kit`

[中文版](2026-12-24-steps-leave-the-heading.zh.md)

In a narrow window, a step that shows its duration on a second line was taken for the heading of the whole run. Every few steps that appeared made the app work through all the steps above them again, and the place under a pinned heading could be one line too tall, or one line too short, which hid the open step's heading behind the run's. A step now changes only itself.

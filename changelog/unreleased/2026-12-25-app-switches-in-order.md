# Hiding an app and showing it again at once keeps it shown

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `workbench`
- **PR:** [#2515](https://github.com/Prism-Shadow/penguin-harness/pull/2515), [#2501](https://github.com/Prism-Shadow/penguin-harness/pull/2501), [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519)

[中文版](2026-12-25-app-switches-in-order.zh.md)

Two changes to an Agent's workbenches made right after each other could be written the wrong way round when the disk was slow: an app that was hidden and shown again at once stayed hidden. They are now written in the order they were made. This holds for showing and hiding in the App Center and the sidebar, switching workbenches on and off, going back to a version, and deleting.

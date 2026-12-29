# Keep preset discounts on first Project retry

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `library/project`
- **PR:** [#2571](https://github.com/Prism-Shadow/penguin-harness/pull/2571)

[中文版](2026-12-28-initial-project-discounts.zh.md)

Fixed a first-start retry that created the default Project with preset models but no discounts after a failed database insert. Existing model configurations and their pricing are unchanged.

# A shortened line inside a tooltip's trigger shows one tooltip

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2427](https://github.com/Prism-Shadow/penguin-harness/pull/2427)

[中文版](2026-12-22-one-tooltip-per-line.zh.md)

Resting the pointer on a shortened line whose control already has its own tooltip, such as the command of a background process, opens that tooltip alone. The full-text hint for shortened lines no longer draws an identical second panel on top of it.

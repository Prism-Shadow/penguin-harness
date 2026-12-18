# Install multiple plugins in the background

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `library/plugin`, `web`
- **PR:** [#2307](https://github.com/Prism-Shadow/penguin-harness/pull/2307)

[中文版](2026-12-18-parallel-plugin-installs.zh.md)

Added support for starting another plugin install while the first continued in the background. Searching, switching categories and changing layouts kept each install running through its final Agent step.

Each plugin kept its own progress, log and cancel action. Selecting an active batch item reopened its download panel. The market prevented duplicate installs of the same package on the same machine.

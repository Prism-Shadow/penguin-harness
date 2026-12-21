# The plugins page's update line sits on its sentence's rhythm

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `library/plugin`
- **PR:** [#2129](https://github.com/Prism-Shadow/penguin-harness/pull/2129)
- **Issue:** [#2116](https://github.com/Prism-Shadow/penguin-harness/issues/2116)

[中文版](2026-12-10-market-notice-rhythm.zh.md)

The line under the plugins page title (「4 个可升级 · 升级 · 忽略」) now draws Update and Dismiss as the shared `TextAction` presses (「[升级]」「[忽略]」) at the sentence's own size, aligned to its baseline, where they were a smaller link-button rung centred beside it. The two presses sit together, closer to each other than to the sentence, and a wrapped line keeps the notices' vertical gap. The update dot hangs in the page inset so the sentence starts on the page title's edge, and the line takes the same top spacing as the other notices under the title.

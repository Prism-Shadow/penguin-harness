# No more machine errors in a member's Cost Center

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2481](https://github.com/Prism-Shadow/penguin-harness/pull/2481)

[中文版](2026-12-24-member-machine-stream.zh.md)

The Web App asked for the machines' event stream for everyone, though only administrators may read it. Each refusal was listed as an error in that member's Cost Center. The app now asks only for administrators, and starts or stops when it learns that the person's role has changed.

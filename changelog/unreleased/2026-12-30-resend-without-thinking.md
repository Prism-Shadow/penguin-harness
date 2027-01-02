# A conversation goes on when Claude refuses its earlier thinking

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2598](https://github.com/Prism-Shadow/penguin-harness/pull/2598), [#2031](https://github.com/Prism-Shadow/penguin-harness/pull/2031)

[中文版](2026-12-30-resend-without-thinking.zh.md)

Claude ties its thinking to everything written before it, and refuses the conversation with an HTTP 400 when any of that has changed. The Agent now sends the same request once more without the earlier thinking, so the conversation goes on in full. Before, it was cut down to a hand-off note or ended with the error.

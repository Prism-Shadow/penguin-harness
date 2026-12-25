# A refused step says so instead of "Done"

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2517](https://github.com/Prism-Shadow/penguin-harness/pull/2517), [#2344](https://github.com/Prism-Shadow/penguin-harness/pull/2344)

[中文版](2026-12-23-refused-step.zh.md)

A run whose tool calls were all refused folded into "✓ Done, 1 step", as if the command had run. The folded line now reads "Denied", with who refused where that is known, live and after a reload. A run with only some calls refused counts them after its steps: "3 steps, 1 denied".

A refusal that carries no record of who made it reads "Denied"; it used to read "Denied · auto", also when a person had refused before the reload.

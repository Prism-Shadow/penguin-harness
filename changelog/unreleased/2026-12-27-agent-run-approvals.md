# A command an agent started leaves approvals to the user

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `library/session`, `packages/cli`, `packages/docs`
- **PR:** [#2566](https://github.com/Prism-Shadow/penguin-harness/pull/2566)

[中文版](2026-12-27-agent-run-approvals.zh.md)

## What changed

- `penguin run` and `penguin session input` ask at the terminal when their session needs an approval. When an agent started them, they no longer do: the approval stays open in the app for the user, and the command waits for the answer given there. Before, the command stopped at a question nobody saw, and the agent could answer it for the user.
- At a terminal of your own nothing changes.

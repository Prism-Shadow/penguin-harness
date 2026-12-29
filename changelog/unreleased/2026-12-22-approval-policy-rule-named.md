# The CLI names the command-policy rule that stopped a run

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `cli`, `session`, `docs`

[中文版](2026-12-22-approval-policy-rule-named.zh.md)

A command-policy rule with the action `ask` needs a person in every approval mode. Without a terminal, the CLI stopped the run and advised a mode with `--approve`, which could not help. The error now names the rule and where to change it.

## Details

- `penguin run --approve allow-all` stops at such a call as well. Before, it took the next line of its input for the answer.
- A new `penguin chat` from a pipe stops there too, unless `--approve` named a mode that asks.
- `penguin session input` says the same.
- A run stopped this way no longer adds that an answer came too late, when nobody gave one.

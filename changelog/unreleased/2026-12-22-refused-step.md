# A run whose steps failed no longer reads "Done"

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `web`

[中文版](2026-12-22-refused-step.zh.md)

A run in which every step failed or ran out of time reads "Failed", and otherwise the failed steps are counted beside the step count. A command that ended with an exit code other than 0 did run, so it still counts as done, but its row now says the code, and so does the folded run beside its step count. A run whose steps were refused says "Denied by you" when the answer was given in this window.

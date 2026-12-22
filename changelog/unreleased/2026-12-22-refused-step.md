# A refused step no longer reads "Done"

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-22-refused-step.zh.md)

A command you denied folded into "Done, 1 step", as if it had run. A run whose only steps were refused now reads "Denied", folded and open, and a run where some steps were refused says how many beside its step count. "Denied by you" stands there when the answer was given in this window, "Denied by a rule" when a command rule refused. Where the conversation does not record who refused, as after a reload or in an older one, it says only "Denied"; it no longer claims that the refusal was automatic.

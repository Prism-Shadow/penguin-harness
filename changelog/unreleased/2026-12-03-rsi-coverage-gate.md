# Proof approval checks actual runs and per-domain coverage

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-coverage-gate.zh.md)

Proof issuance now checks each expected case's actual run count against `runs_per_case` (a missing case counts as zero), per-domain coverage symmetry between baseline and candidate, non-empty runtime metadata, and duplicate case ids before approving. Baseline and candidate must evaluate the same holdout case set. Coverage/run failures become gate reasons; an explicit `override_by_user` can still pass them.

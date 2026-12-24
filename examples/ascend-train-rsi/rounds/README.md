# Round records

One directory per retained stage. Each holds a plan, a machine-readable metrics
file and a verdict:

```
0000-baseline/
  plan.md       # what is being measured and why
  metrics.json  # every results.tsv row used by the round, plus the config
  verdict.md    # decision, evidence and rejected alternatives
```

The round names follow the retained stages in `report.md`:

| Directory | Stage | Retained change | Results.tsv tags |
| --- | --- | --- | --- |
| `0000-baseline` | baseline | none | `baseline_full`, `baseline_comm`, `baseline_prof`, `base_r1` |
| `0001-solve-tril` | R1 | `10_solve_tril.py` | `r1_*`, round-1 rejections `r2_shard_grad_op`…`r5_no_limit_all_gathers` |
| `0002-ddp-replicate` | R2 | `20_ddp_replicate.py` | `r2_ddp_replicate`, `r2_ddp_replicate_confirm` |
| `0003-gdn-lean` | R3 | `30_gdn_lean.py` changes 1–5 | `r3_gdn_lean`, `r3_gdn_lean_confirm` |
| `0004-gdn-unbind` | R4 | `30_gdn_lean.py` change 6 | `r4_gdn_unbind`, `r4_gdn_unbind_confirm`, final check |

`metrics.json` copies numbers from `../results.tsv` verbatim. `null` stands for
the TSV's `NA` or `NaN` (crash rows, offline probes and the invalid series
probe). Every evaluator run in `results.tsv` appears in exactly one round's
`attempts` array. `prof_r2` is cited in `report.md` but has no `results.tsv`
row; see the "Known inconsistencies" section of the top-level README.

The report's "round 1" is the baseline plus `0001-solve-tril`; its "round 2" is
`0002` through `0004`. The `r2_`/`r3_`/`r4_`/`r5_` prefixes in a few rejected
tags are hypothesis numbers from round 1, not the retained stages.

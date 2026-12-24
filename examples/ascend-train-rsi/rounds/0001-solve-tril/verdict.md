# Round 0001 verdict — R1 retained, H2–H5 rejected

## R1 retained

`10_solve_tril.py` takes the step from **13,896.083 ms to 2,445.856 ms**
(**-82.4%**, 5.7× tokens/s), confirmed at 2,442.271 ms on an independent run.
Loss drift is 0.006% (`loss_first`) and 0.011% (`loss_last`), with no NaN/Inf.
Peak HBM rises from 76.32 to 90.49 GB (+14.2 GB of autograd intermediates).

The first formulation, a whole-64 Neumann series, is invalid: `||L^6||~3e6`, the
fp32 partial sums cancel from 3e6 down to ~1e3, and the loss goes NaN. The
block-16 forward substitution with a finite series on each 16×16 diagonal block
is the retained form.

The loader refactor (`r1_refactor_check`, 2,479.766 ms) is a control, not a new
candidate. The TSV prose says it is "within the 0.6% rep-to-rep spread"; the
measured difference from `r1_blocked_solve` is +1.4%. It is still inside the 3%
keep rule and the surface was treated as behaviour-preserving.

## Rejected

| # | Direction | Result |
| --- | --- | --- |
| H2 | `FULL_SHARD` → `SHARD_GRAD_OP` (ZeRO-3 → ZeRO-2) | OOM crash: 120.88 GiB allocated of 123.16 GiB, ~+30.5 GiB over the 90.49 GiB peak. Restored. |
| H3 | FSDP `forward_prefetch=True` | 2,461.581 ms vs 2,445.856/2,442.271 incumbent runs: +0.6%, inside noise. The collectives are bandwidth-saturated, not latency-exposed. Restored. |
| H4 | Partial residency of FSDP units | Crash: budget reached after 16 units, then `AssertionError` in FSDP `_post_backward_hook` (expects the sharded flat-param view). Unsound without reimplementing the flat-param lifecycle. Restored. |
| H5 | `limit_all_gathers=False` | 3,470.248 ms vs 2,445.856 (+42%): the default rate limiter is load-bearing. Restored. |

`final_state_check` re-verifies the retained R1 surface after every rejected
patch is removed: 2,445.434 ms, same losses. The next round starts from this
incumbent.

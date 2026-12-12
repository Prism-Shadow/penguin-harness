# Round 0002 verdict — R2 retained

`20_ddp_replicate.py` takes the step from **2,445.856 ms to 1,106.055 ms**
(**-54.8%**), confirmed at 1,107.435 ms. Loss drift against the R1 incumbent is
+0.003% (`loss_first`) and -0.010% (`loss_last`); no NaN/Inf. Peak HBM rises
from 90.49 to 106.38 GB (+15.9 GB), below the +27.5 GB prediction because
replication does not need FSDP's flat-param and gather buffers.

`prof_r2` (the post-R2 profile cited in `report.md`) shows 8 all-reduces totalling
0.070 s and zero all-gather/reduce-scatter, which is the predicted removal of
1.375 s + 0.802 s of HCCL. The `prof_r2` trace and run log exist on the host, but
`prof_r2` has no row in `results.tsv`; see the top-level README.

The harness's `params_b` column moves from 13.488 B (sharded) to 26.976 B
(replicated), and the reported `mfu` changes meaning accordingly. `step_time_ms`
and `tokens_per_s` are unaffected. MFU must not be compared across this
boundary.

The DDP surface is the new incumbent for the gated-delta-rule rounds.

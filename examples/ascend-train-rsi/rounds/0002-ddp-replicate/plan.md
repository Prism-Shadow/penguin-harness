# Round 0002 — replicate the frozen base with DDP (R2)

## Hypothesis

The `prof_r1` re-analysis shows the R1 incumbent is communication-bound: 2.178 s
of a 2.474 s step is HCCL, almost entirely overlapped with 1.62 s of compute.
The 129 all-gathers (1.375 s) carry 422 MB of frozen weights per wrapped unit at
the 40 GB/s/rank roofline, and the 64 reduce-scatters (0.802 s) carry ~422 MB of
FSDP flat gradients even though the base gradients are exactly zero. The frozen
27 B base fits on one device, so replicating it with DDP instead of sharding it
with FSDP `FULL_SHARD` should remove both collectives and leave only the 84 MB
LoRA all-reduce.

## Candidate change

`20_ddp_replicate.py` rebinds `torch.distributed.fsdp.FullyShardedDataParallel`
before `train_step.py` imports it. A `FULL_SHARD` call at `train_step.py:187`
returns a local module wrapped in `DistributedDataParallel`; any other strategy,
or world size 1, falls through to the real FSDP.

## Acceptance

Correctness gate plus ≥3% `step_time_ms` improvement, confirmed independently.
Predicted cost: +27.5 GB HBM per rank (90.49 → ~118 GB of 131 GB). If it does not
fit, the candidate is an OOM crash and is rejected.

Note that `params_b` and `mfu` change meaning after this round: the harness
multiplies the un-sharded parameter count (13.488 B sharded → 26.976 B
replicated). `step_time_ms` and `tokens_per_s` are unaffected and are the
quantities the keep rule uses.

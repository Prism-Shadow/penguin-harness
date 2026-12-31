# Patch bundle

The retained surface is a loader plus three independently removable Python
modules, not a set of unified diffs. Each module replaces one intercepted call
site at import time, so the whole candidate is one reviewable file and deleting
the file restores that part of the baseline exactly.

```
base.txt                 pins: stack versions and sha256 of every fixed file
apply.sh                 install the loader and modules into a run root
restore.sh               remove them and return to the baseline surface
modules/
  sitecustomize.py       loader; imports NN_*.py in filename order
  10_solve_tril.py       R1  block-16 forward substitution instead of the AICPU solve
  20_ddp_replicate.py    R2  replicate the frozen base with DDP instead of FSDP FULL_SHARD
  30_gdn_lean.py         R3+R4 leaner, numerically equivalent gated-delta-rule path
```

## Application order

`apply.sh` installs the modules in this order by default. The loader itself
imports the files in filename order (`10`, `20`, `30`). `20` must see the same
`train_step.py` shown in `base.txt`; it rebinds
`torch.distributed.fsdp.FullyShardedDataParallel` before the harness imports it.
`30` imports `transformers.models.qwen3_5.modeling_qwen3_5` and rebinds the
module global `torch_chunk_gated_delta_rule`.

## Usage

```bash
# run root already contains the fixed train_eval.sh and train_step.py
bash patches/apply.sh /opt/ascend-train-rsi          # all three
bash patches/restore.sh /opt/ascend-train-rsi        # back to baseline
bash patches/apply.sh /opt/ascend-train-rsi 10       # R1 only

# to switch from one partial surface to another, restore first
bash patches/restore.sh /opt/ascend-train-rsi
bash patches/apply.sh /opt/ascend-train-rsi 10 20
```

`train_eval.sh` sets `PYTHONPATH=$ROOT`, which is why the loader at
`<run-root>/sitecustomize.py` is imported automatically. If the run root already
has an unrelated `sitecustomize.py`, `apply.sh` refuses to overwrite it.
`apply.sh` also refuses to install a subset while modules outside that selection
remain in `rsi_patches`; run `restore.sh` first so unselected modules cannot be
loaded together.

## What the modules do, and what they do not change

| Module | Intercepted call site | Change |
| --- | --- | --- |
| `10_solve_tril.py` | `torch.linalg.solve_triangular` | Guarded replacement of the unit-lower-triangular fp32 solve: 8-term finite Neumann series for 16×16 diagonal systems, block-16 forward substitution above that. |
| `20_ddp_replicate.py` | `torch.distributed.fsdp.FullyShardedDataParallel` | When called with `FULL_SHARD`, returns a local module wrapped in `DistributedDataParallel` instead. The frozen 27 B base is replicated rather than sharded. |
| `30_gdn_lean.py` | `modeling_qwen3_5.torch_chunk_gated_delta_rule` | Same formula, chunk size, dtypes and op kinds; one wide solve for both right-hand sides, no zero-pad copies, hoisted transpose, `stack`/`unbind` instead of per-chunk in-place slices, `addcmul`, one `exp`, cached mask. |

None of them changes the loss, the AdamW update, the dtype policy, the seed, the
token stream or the batch shapes. `base.txt` records the exact harness hashes;
`assets/AGENTS.md` is the fixed search contract.

## Applicability

The modules target the stack in `base.txt`: transformers 5.23.0 with the
Qwen3.5 reference path, torch 2.10.0+cpu, torch_npu 2.10.0.post7, CANN 9.2.1,
and the pinned `train_step.py`. `10_solve_tril.py` is guarded by shape, dtype and
`unitriangular` checks and falls back to the original operator otherwise.
`20_ddp_replicate.py` falls back to FSDP on world size 1 or a non-`FULL_SHARD`
strategy. `30_gdn_lean.py` falls back to the reference implementation for packed
sequences (`cu_seqlens`). Re-verify the call sites before applying to a different
transformers release.

## Rollback

Each module is independently removable: delete it (or rename it with a leading
`_`, which the loader skips) and re-run the evaluator. The expected step times
are ~2,446 ms without `20`/`30`, ~1,106 ms without `30`, and ~13,896 ms with the
whole bundle removed.

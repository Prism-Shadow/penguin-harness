# Assets

The fixed evaluator, the fixed training harness and the search contract used by
the run.

| File | Purpose |
| --- | --- |
| `train_eval.sh` | Fixed evaluator: `torchrun --nproc_per_node=2`, 8 timed steps + 2 warmup, seq 1024, micro-batch 1, grad-accum 1, seed 1234, LoRA r=16 alpha=32. Prints one JSON line. |
| `train_step.py` | Fixed training step. Everything that defines the mathematics — loss, AdamW update, bf16/fp32 policy, token stream, shapes — lives here and must not be edited. |
| `AGENTS.md` | The search contract: what is fixed, what may be changed, the correctness gate, the 3% keep rule and the loop discipline. |

`base.txt` in `../patches/` pins the sha256 of all three files.

## Dependencies

- Python 3.11; torch 2.10.0+cpu, torch_npu 2.10.0.post7, CANN 9.2.1,
  transformers 5.23.0.
- One node with two Ascend 950PR devices, `ASCEND_RT_VISIBLE_DEVICES=0,1`,
  HCCL backend, one process per device.
- The Qwen3.8-27B bf16 checkpoint at `/opt/models/Qwen3.8-27B-bf16`. The
  weights are read-only and never modified.
- `flash-linear-attention` and `causal_conv1d` are not installed; the logs show
  the reference PyTorch fallbacks. That is the surface the results were measured
  on.

## Fixed paths

`train_eval.sh` hardcodes `ROOT=/opt/ascend-train-rsi` and
`MODEL=/opt/models/Qwen3.8-27B-bf16`, and exports `PYTHONPATH="$ROOT"` so the
loader at `$ROOT/sitecustomize.py` is imported at interpreter start. To reproduce
the numbers, use the same layout. Changing those paths changes the evaluator
hash in `base.txt` and makes the comparison non-identical.

Raw profiler traces (`prof_baseline/`, `prof_r1/`, `prof_r2/`, `prof_r3/`, more
than 15 GB) are not shipped. The short run logs under `../logs/` are included;
profile-derived statements in `report.md` are marked as such and cannot be
re-derived from the repository alone.

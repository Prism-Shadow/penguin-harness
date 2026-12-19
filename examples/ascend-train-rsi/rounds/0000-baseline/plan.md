# Round 0000 — baseline and noise band

## Hypothesis

The untouched training harness is the reference: Qwen3.8-27B bf16 with LoRA
(r=16, alpha=32) on 256 decoder linears, FSDP `FULL_SHARD` over two Ascend
950PR, sequence length 1024, micro-batch 1, grad-accum 1, 8 timed steps after 2
warmup steps, seed 1234.

## What is measured

- `baseline_full`: the timed reference.
- `baseline_comm`: the same surface with `--mode comm`, which synchronises the
  collectives; its stall share is an upper bound, not a perf number.
- `baseline_prof`: three steps under the torch_npu profiler, used for the kernel
  budget. The raw trace is not shipped.
- `base_r1`: a no-change replicate to size the run-to-run noise band.

## Acceptance

The reference must be stable enough for the 3% keep rule. The observed
run-to-run spread on `step_time_ms` is 0.04% at ~13.9 s/step and 0.01% on loss.

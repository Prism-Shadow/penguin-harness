# Ascend Training Autoresearch

You are running an autoresearch loop for **training-step efficiency** of Qwen3.8 on a domestic Ascend system, following the transferable research discipline of ERNIE Evolve / Kunlunxin P800: hypothesis-driven exploration, isolated candidate changes, an independent fixed correctness/performance evaluation, rejection of invalid or noisy candidates, and a reproducible experiment trail. Do not assume any accelerator-specific trick transfers to Ascend 950; derive every idea from this stack and measure it here.

## What is being trained, and what is fixed

- Base model: `/opt/models/Qwen3.8-27B-bf16` (bf16 weights, multimodal `Qwen3_5ForConditionalGeneration`; training uses the text path only, the vision tower stays frozen). The weights are never modified on disk.
- Method: **LoRA** on the decoder linears; the base model is frozen. Any candidate that turns this into full-parameter fine-tuning, or that changes which parameters receive gradients, is out of scope unless the human asks for it.
- **The mathematics is fixed.** Loss definition, optimiser update rule, learning rate schedule, dtype policy (bf16 compute with fp32 master weights), random seed, token stream and batch shapes must not change. A faster step that computes different math is not a result, even if the loss curve still looks plausible.
- The training workload is fixed by `train_eval.sh`: fixed synthetic token stream derived from a fixed seed, fixed sequence length, fixed micro-batch and gradient-accumulation count, fixed step count.

## Search scope

Candidate surfaces: FSDP/ZeRO configuration and sharding strategy, activation checkpointing and offloading, optimiser implementation, communication scheduling (bucket size, prefetch, overlap), collective placement, host-device synchronisation, memory allocator settings, and — most importantly — **operators and kernels**: RMSNorm, SwiGLU/MLP, RoPE, gated-delta-net (linear attention) forward **and backward**, attention, output-head gradient, cross-entropy. Replacing a vendor operator with a Triton / AscendC / vendor-DSL kernel is in scope when it computes the same values; state the numerical-equivalence evidence (max abs/rel difference against the incumbent path, on the real shapes).

Out of scope: changing the model's numbers (lower-precision weights, quantised training, approximated kernels with different numerics), changing the loss or optimiser, changing the data or seed, and editing the evaluator.

## Evaluation

`bash /opt/ascend-train-rsi/train_eval.sh <tag> [extra args]` runs two ranks over both NPUs and prints one JSON line: `step_time_ms`, `tokens_per_s`, `mfu`, `peak_hbm_gb`, `comm_stall_pct` (in `--mode comm`), `loss_first`, `loss_last`. A `--mode perf` run is the timed measurement; `--mode comm` instruments the collectives (it synchronises, so it is slower — use it only for the stall share).

Exactly one evaluation at a time. A missing JSON line, a non-zero exit, or a run over 20 minutes counts as `crash`.

## Correctness gate (all must hold)

1. `status == "ok"`, no NaN/Inf, gradient norms inside the incumbent band.
2. `loss_first` within ±2% of the incumbent's, same seed and data.
3. `loss_last` within ±2% of the incumbent's after the fixed number of steps.
4. Any candidate that changes a kernel must also report its numerical difference against the incumbent kernel on the production shapes.

## Keep rule

Keep only when the correctness gate passes **and** `step_time_ms` improves by at least **3%** (equivalently tokens/s or MFU), reproduced by an independent `confirm` run of the same surface before it becomes the incumbent. Otherwise restore every touched repository/config/dependency to the incumbent and log the failed round.

## Loop

1. Inspect the incumbent, its profile and `results.tsv`; state a falsifiable hypothesis and the intended files/configuration.
2. Snapshot the incumbent; create a uniquely tagged branch/commit in each touched repository; record launch/config and dependency changes.
3. Run the fixed evaluator once. Read the JSON and logs, and verify the evaluator inputs and scoring were untouched.
4. Keep or restore, then append exactly one row to `results.tsv` (tag, change reference, step time, tokens/s, MFU, HBM, comm stall, losses, status, hypothesis, decision).
5. Commit nothing to the delivered surface until a candidate is confirmed; keep every rejected branch as a diff reference.
6. Report in `report.md`: baseline fingerprint, every round, rejected directions, retained diff, numerical-equivalence evidence, and exact reproduction/rollback commands.

## Environment facts

- Two Ascend 950PR devices; `ASCEND_RT_VISIBLE_DEVICES=0,1`; HCCL backend; one process per device.
- torch 2.10.0+cpu, torch_npu 2.10.0.post7, CANN 9.2.1, transformers 5.23.0, triton for CANN present.
- The w8a8 checkpoint at `/opt/models/Qwen3.8-27B-w8a8` is an inference artefact and is not used here.
- `train_eval.sh` sources the CANN environment itself; a bare shell needs `source /usr/local/Ascend/cann/set_env.sh` before importing torch_npu.

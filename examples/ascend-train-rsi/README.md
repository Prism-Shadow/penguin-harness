# Ascend Training-Infrastructure RSI

A reproducible RSI (research/self-improvement) run on the training step of
Qwen3.8-27B on domestic AI hardware: profile the step, keep only changes that
clear a fixed correctness gate and a 3% keep rule on an independent confirm run,
and record every attempt, including the rejected ones.

Refs: [Prism-Shadow/penguin-harness-community#89](https://github.com/Prism-Shadow/penguin-harness-community/issues/89).

## Setting

- One node, **2 × Ascend 950PR**, `ASCEND_RT_VISIBLE_DEVICES=0,1`, HCCL, one
  process per device. No multi-node or multi-host claim.
- Qwen3.8-27B in bf16 with **LoRA r=16, alpha=32** on 256 decoder linears; the
  27 B base is frozen.
- Sequence length 1024, micro-batch 1, grad-accum 1, 8 timed steps after 2 warmup
  steps, deterministic synthetic token stream from seed 1234.
- Fixed evaluator `assets/train_eval.sh` and fixed harness
  `assets/train_step.py` (sha256 in `patches/base.txt`). The evaluator prints one
  JSON line with `step_time_ms`, `tokens_per_s`, `mfu`, `peak_hbm_gb`,
  `comm_stall_pct`, `loss_first` and `loss_last`.

## Result

| Stage | Tag | Step time (ms) | Tokens/s | Peak HBM (GB) | loss_first | loss_last | Decision |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| baseline | `baseline_full` | 13,896.083 | 147.4 | 76.32 | 12.947208 | 12.655046 | reference |
| R1 | `r1_blocked_solve` | 2,445.856 | 837.3 | 90.49 | 12.946408 | 12.653697 | kept; confirm 2,442.271 |
| R2 | `r2_ddp_replicate` | 1,106.055 | 1,851.6 | 106.38 | 12.946781 | 12.652473 | kept; confirm 1,107.435 |
| R3 | `r3_gdn_lean` | 1,059.256 | 1,933.4 | 106.66 | 12.945992 | 12.652463 | kept; confirm 1,057.794 |
| R4 | `r4_gdn_unbind` | **913.177** | **2,242.7** | 106.66 | 12.945194 | 12.653270 | kept; confirm 913.937 |
| final state check | `r4_final_state_check` | 913.897 | 2,241.0 | 106.51 | 12.947149 | 12.653434 | control |

Cumulative against the baseline: **-93.4% step time and 15.2× tokens/s**.
Loss drift for the R4 keep run against the baseline is 0.016% (`loss_first`) and
0.014% (`loss_last`); the final state check is 0.0005% / 0.013%. No NaN/Inf, and
`lora_modules` is 256 throughout.

The retained candidate measures 913.177 ms. Two independent runs of the same
surface bracket it at 913.937 ms (confirm) and 913.897 ms (final state check),
both in the same band. The `913.897 ms` figure in the headline is the final state
check; it is not a different patch. Likewise, 2,242.7 tok/s is the keep run and
2,241.0 tok/s is the state check; the 0.08% difference is run-to-run noise, not a
second result.

The complete numbers, per-attempt hypotheses and rejected directions are in
[report.md](report.md), [results.tsv](results.tsv) and [rounds/](rounds/).

## Where the gain came from

The result is dominated by two changes, not by a new kernel:

1. **R1 — remove the AICPU fallback for the gated-delta-rule triangular solve.**
   `transformers/models/qwen3_5/modeling_qwen3_5.py:385` ran
   `torch.linalg.solve_triangular` on the AICPU: 192 calls per step at ~63 ms
   each, about 12.2 s of the 13.9 s baseline step. `10_solve_tril.py` replaces it
   with block-16 forward substitution whose 16×16 diagonal systems use a finite
   Neumann series. The step drops from 13.9 s to **2.45 s**.
2. **R2 — replicate the frozen base with DDP instead of FSDP `FULL_SHARD`.**
   At the R1 incumbent the step was 88% HCCL: 129 all-gathers of frozen weights
   (1.375 s) and 64 reduce-scatters of exactly-zero base gradients (0.802 s).
   Replicating the 27 B base on both ranks drops both collectives and leaves a
   single 84 MB LoRA all-reduce. The step drops from 2.45 s to **1.11 s**.

R3 and R4 then reduce kernel count in the gated-delta path (1.11 s → 0.913 s).
R2 changes the meaning of the harness's derived `params_b` / `mfu` columns:
13.488 B sharded → 26.976 B replicated. `step_time_ms` and `tokens_per_s` are
unaffected; **do not compare MFU across the R2 boundary**.

None of the retained changes alters the model mathematics, loss, optimiser,
seed, token stream or dtype policy. R1 and R3/R4 compute the same functions; R2
changes the parallel strategy while both ranks consume the same token batch, so
the averaged gradient is unchanged.

## Fixed evaluation contract

From `assets/AGENTS.md`:

- The mathematics is fixed: loss, AdamW update, learning-rate schedule, bf16
  compute with fp32 master weights, seed, token stream and batch shapes.
- The evaluator and training harness are fixed; only candidate source/config
  changes may alter what is measured.
- Correctness gate: `status == "ok"`, no NaN/Inf, both losses within ±2% of the
  incumbent, and kernel changes must report their numerical difference on
  production shapes.
- Keep rule: the gate must pass **and** `step_time_ms` must improve by at least
  3%, reproduced by an independent `confirm` run. Otherwise restore the
  incumbent and record the failed attempt.
- Exactly one evaluation at a time; a missing JSON line, a non-zero exit or a
  run over 20 minutes counts as `crash`.

## Layout

| Path | Content |
| --- | --- |
| `report.md` | Combined round-1 + round-2 report: diagnosis, retained changes, numerical evidence, rejections, remaining gap |
| `results.tsv` | Raw machine-readable table, one row per evaluator attempt and offline probe |
| `experience.jsonl` | One JSON line per attempt: hypothesis, change, metric, result, verdict |
| `patches/` | Loader + three retained modules, `base.txt`, `apply.sh`, `restore.sh`, and the patch README |
| `rounds/` | Baseline, R1, R2, R3 and R4: plan, metrics and verdict |
| `assets/` | Fixed evaluator, fixed training harness and the search contract |
| `logs/` | Representative run logs (baseline, every keep/confirm, crashes, final checks, profiles) |

## Patch bundle

The experiments are import-time monkeypatches, so they are shipped as Python
modules rather than unified diffs. `patches/modules/sitecustomize.py` is the
loader; `train_eval.sh` puts the run root on `PYTHONPATH`, so the loader is
imported at interpreter start and imports every `rsi_patches/NN_*.py` in
filename order.

| Module | Call site | Change |
| --- | --- | --- |
| `10_solve_tril.py` | `torch.linalg.solve_triangular` | Block-16 forward substitution for the unit-lower-triangular fp32 case |
| `20_ddp_replicate.py` | `torch.distributed.fsdp.FullyShardedDataParallel` | `FULL_SHARD` returns a DDP-wrapped local module |
| `30_gdn_lean.py` | `modeling_qwen3_5.torch_chunk_gated_delta_rule` | Structurally leaner, numerically equivalent gated-delta path (R3 + R4) |

Each module is independently removable; deleting one restores that part of the
surface. `patches/README.md` gives the exact order, applicability and rollback.

## Reproduction

The fixed evaluator hardcodes `ROOT=/opt/ascend-train-rsi` and
`MODEL=/opt/models/Qwen3.8-27B-bf16`. Use that layout; changing either path
changes the evaluator hash and the comparison is no longer identical.

```bash
# 1. Recreate the fixed run root on the Ascend host.
export RUN_ROOT=/opt/ascend-train-rsi
mkdir -p "$RUN_ROOT"
install -m 0755 examples/ascend-train-rsi/assets/train_eval.sh "$RUN_ROOT/"
install -m 0644 examples/ascend-train-rsi/assets/train_step.py "$RUN_ROOT/"
install -m 0644 examples/ascend-train-rsi/assets/AGENTS.md "$RUN_ROOT/"

# 2. Install the retained bundle (loader + 10, 20, 30).
bash examples/ascend-train-rsi/patches/apply.sh "$RUN_ROOT"

# 3. Run the fixed evaluator. Expect ~913 ms/step, ~2,242 tok/s,
#    loss_first ~12.945, loss_last ~12.653, status "ok".
bash "$RUN_ROOT/train_eval.sh" r4_check

# 4. Baseline check: remove the bundle and re-run. Expect ~13,896 ms/step.
bash examples/ascend-train-rsi/patches/restore.sh "$RUN_ROOT"
bash "$RUN_ROOT/train_eval.sh" baseline_check
```

A partial surface is supported after `restore.sh`, e.g.
`apply.sh "$RUN_ROOT" 10` for R1 only; `apply.sh` refuses to leave unselected
modules loaded. The same evaluator accepts `--mode comm` (collective stall
instrumentation; slower and synchronising) and `--profile <dir>` (raw torch_npu
trace). The raw profiler
traces behind the profile statements (more than 15 GB) are **not** shipped; the
short run logs under `logs/` are.

## What is not claimed

- **No multi-node or multi-host result.** The run is one node with two devices.
- **No fused kernel.** R1–R4 are source-level changes. The report's remaining-gap
  section explains why fused Triton/AscendC kernels were not attempted.
- **No model, loss, optimiser or precision change.** LoRA only; the base stays
  frozen.
- **No MFU comparison across R2.** The replicated `params_b` changes the derived
  MFU; use `step_time_ms` and `tokens_per_s`.
- **No universal Ascend result.** The measurements are from one machine, one
  stack (CANN 9.2.1, torch_npu 2.10.0.post7, transformers 5.23.0) and one
  workload shape.
- **Not the full issue #89 scope.** The issue asks for RSI evolution across
  training kernels and communication infra. This delivery is one measured
  single-node case with three retained modules; it does not claim to have
  covered every kernel surface or distributed scale.

## Known inconsistencies

Numbers were checked against `results.tsv`; nothing below was silently changed.

- `report.md` §2 cites two pre-existing spot checks, `review_on.log`
  (2,507.0 ms) and `review_off.log` (13,904.2 ms). They have no rows in
  `results.tsv`; the logs are included under `logs/`.
- `report.md` §10 counts `prof_r2` among the eleven round-2 rows, but
  `results.tsv` has no `prof_r2` row (the log is included). The other ten rows
  match.
- The report's R4 stage delta of -13.7% is measured against the R3 confirm run
  (1,057.794 → 913.177 ms). Against the R3 keep run it is -13.8%
  (1,059.256 → 913.177 ms); `rounds/0004-gdn-unbind/metrics.json` records both.
- The remote report's round-2-alone figure was -62.6%; the exact arithmetic
  from `results.tsv` (2,445.856 → 913.177 ms) is -62.7%, and `report.md` was
  corrected to -62.7%. No raw row changed.
- The report's headline R4 number is the keep run (913.177 ms); the delivered
  final state check is 913.897 ms. Both are in `results.tsv` and are the same
  surface.
- The `r1_refactor_check` row's prose says 2,479.8 vs 2,445.9 ms is "within the
  0.6% rep-to-rep spread"; the measured difference is +1.4%. It remains inside
  the 3% keep rule and the refactor was treated as behaviour-preserving.
- The `r3_forward_prefetch` row's prose says "-0.6%"; the measured
  2,461.581 vs 2,445.856 ms is +0.6% (slower). The rejection is unchanged.
- The round-1 report's detailed evidence section referred to a "previous
  revision" that was not archived. `report.md` §3 here reconstructs it from
  `results.tsv`, the retained patch and the run logs.
- Raw profiler traces and some scratch diagnostic scripts referenced by
  `report.md` §8 were not archived on the experiment host. The fixed evaluator,
  harness and run logs are sufficient to reproduce the headline measurement, but
  not to re-derive every profile-derived number.
- `report.md` §7/§8 also references `snapshots/*_rejected/` for the rejected
  diffs. Those snapshots (and the profiler traces) live on the experiment host
  and are not shipped; the rejected attempts are still recorded in
  `results.tsv`, `rounds/` and `logs/`.

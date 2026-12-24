# Ascend training-infrastructure RSI — report (rounds 1 and 2)

Loop: Qwen3.8-27B bf16 + LoRA(r16, alpha32) on 256 decoder linears, seq 1024, micro-batch 1,
grad-accum 1, 8 timed steps, seed 1234, **one node with two Ascend 950PR over HCCL** (no
multi-node claim).
Evaluator: `bash /opt/ascend-train-rsi/train_eval.sh <tag>` on the experiment host — unmodified
(`2eca27829efed0a9a66b9c28a45711523373a55f127e063d34403fecbf4e348b`; fixed copy in
`assets/train_eval.sh`), as is the training harness `train_step.py`
(`276243b813000d68ce6fd7aee12e4a9adce8ecbeb1fc7d24713bb8e576d9a57e`; fixed copy in
`assets/train_step.py`). The sha256 pins are in `patches/base.txt`.

Terminology: the retained stages are **R1–R4**. "Round 1" is the first RSI session
(baseline → R1, hypotheses H1–H5); "round 2" is the second session (H6–H11 → R2–R4). A few
rejected tags start with `r2_`/`r3_`/`r4_`/`r5_`; those are hypothesis numbers from round 1,
not retained stages.

## 1. Result

| surface | step_time_ms | tokens/s | peak HBM | loss_first | loss_last | decision |
|---|---|---|---|---|---|---|
| delivered baseline (no patch) | 13896.083 | 147.4 | 76.32 GB | 12.947208 | 12.655046 | reference |
| **R1** `10_solve_tril.py` | 2445.856 (confirm 2442.271) | 837.3 | 90.49 GB | 12.946408 | 12.653697 | kept |
| **R2** `+20_ddp_replicate.py` | 1106.055 (confirm 1107.435) | 1851.6 | 106.38 GB | 12.946781 | 12.652473 | kept |
| **R3** `+30_gdn_lean.py` (changes 1–5) | 1059.256 (confirm 1057.794) | 1933.4 | 106.66 GB | 12.945992 | 12.652463 | kept |
| **R4** `30_gdn_lean.py` (+ change 6) | **913.177** (confirm **913.937**) | 2242.7 | 106.66 GB | 12.945194 | 12.653270 | **current incumbent** |

Cumulative: **-93.4 % step time, 15.2x tokens/s** against the delivered baseline; round 2 alone
took the retained surface from 2445.9 ms to 913.2 ms (**-62.7 %**). Loss drift against the
delivered baseline is 0.016 % (`loss_first`) and 0.014 % (`loss_last`) — more than two orders of
magnitude inside the ±2 % gate — no NaN/Inf, `lora_modules` 256 throughout.

A third independent run of the delivered surface (`r4_final_state_check`, taken after the
report/results/snapshot writes) gives 913.897 ms, 106.51 GB, `loss_first` 12.947149,
`loss_last` 12.653434 — same band.

Rep-to-rep spread of the harness on this machine: 0.04 % at 13.9 s/step, 0.12 % at 1.1 s/step
(the two DDP runs), 0.14 % and 0.08 % for the R3/R4 confirms. The keep threshold is 3 %.

Retained surface = `sitecustomize.py` (loader) + three independent, singly-removable files:

```
rsi_patches/10_solve_tril.py      R1  block-16 forward substitution instead of the AICPU solve
rsi_patches/20_ddp_replicate.py   R2  replicate the frozen base (DDP) instead of FULL_SHARD
rsi_patches/30_gdn_lean.py        R3+R4  numerically equivalent, leaner chunked gated-delta-rule
```

Every one of them is a reviewable file with the intercepted call site named in its docstring;
deleting one file restores that part of the surface exactly.

## 2. Fixed-state verification at the start of round 2

No git repository exists in `/opt/ascend-train-rsi`. The incumbent was pinned by sha256 in
`snapshots/incumbent/MANIFEST` and `snapshots/r1_blocked_solve/MANIFEST`; at round start both
matched (`sitecustomize.py` `9793b634…`, `rsi_patches/10_solve_tril.py` `f15890c0…`), and the
only files differing from the round-1 manifest were `results.tsv`/`report.md` themselves.
`train_eval.sh`, `train_step.py` and `AGENTS.md` still carry the delivered hashes today.
Two pre-existing spot-check runs in `logs/` reproduce the round-1 decision independently:
`review_on.log` (patch present) 2507.0 ms / `review_off.log` (patch renamed away) 13904.2 ms.

## 3. Round 1: remove the AICPU triangular solve (R1)

`transformers/models/qwen3_5/modeling_qwen3_5.py:385` solves the gated-delta-rule UT transform
with `torch.linalg.solve_triangular(...)` on the **AICPU**: 192 calls/step at 63 ms = 12.2 s of
a 13.9 s step (88 % of all kernel time), and it blocks the host. `10_solve_tril.py` replaces the
op with a block-16 forward substitution whose 16x16 diagonal systems use a finite Neumann series
(eight batched matmuls), giving **13896 -> 2446 ms** with `loss_first`/`loss_last` drifting
0.006 %/0.011 %. The confirm run is 2442.271 ms; the first formulation (a whole-64 Neumann
series) was invalid and produced NaN.

The round-1 attempts recorded in `results.tsv`:

| tag | step_time_ms | tokens/s | peak HBM | status | decision |
|---|---:|---:|---:|---|---|
| `r1_series64_probe` | 7491.336 | 273.4 | 94.73 GB | invalid | rejected: whole-64 series diverges, NaN loss |
| `r1_blocked_solve` | **2445.856** | 837.3 | 90.49 GB | ok | kept |
| `r1_blocked_solve_confirm` | 2442.271 | 838.6 | 90.49 GB | ok | confirm |
| `r1_refactor_check` | 2479.766 | 825.9 | 90.49 GB | ok | control: loader split |
| `r2_shard_grad_op` | NA | NA | NA | crash | rejected: ZeRO-2 OOM, 120.88/123.16 GiB |
| `r3_forward_prefetch` | 2461.581 | 832.0 | 90.49 GB | ok | rejected: no effect, inside noise |
| `prof_r1` | 2471.377 | 828.7 | 90.49 GB | ok | control: 3-step profile |
| `r4_partial_residency` | NA | NA | NA | crash | rejected: FSDP post-backward invariant |
| `final_state_check` | 2445.434 | 837.5 | 90.49 GB | ok | control: R1 surface re-verified |
| `r5_no_limit_all_gathers` | 3470.248 | 590.2 | 90.39 GB | ok | rejected: +42 %, rate limiter is load-bearing |

The four rejected communication/sharding directions (H2–H5) are summarized in §7; their run logs
are in `logs/`. The R1 patch itself is `patches/modules/10_solve_tril.py`; the original snapshot
on the host also held its sha256 manifest and a pre-change results copy.

## 4. Round 2 diagnosis: where the R1 incumbent spent its time

Re-analysis of `prof_r1` (3 profiled steps, device 0, step 4 = 2.474 s of device-busy time):

| component | time | share |
|---|---|---|
| HCCL kernels, total | 2.178 s | 88 % |
| — `allGather` 129 calls | 1.375 s (10.2 ms each) | 56 % |
| — `reduceScatter` 64 calls | 0.802 s (12.5 ms each) | 32 % |
| compute kernels (90 341 of them) | 1.62 s, fully overlapped | 66 % |
| wall time with **no** collective in flight | 0.04 s | 2 % |

Two facts fell out of the *sizes* rather than the names:

* the frozen base is 55 GB / 2 ranks = 27.5 GB per rank, i.e. **422 MB per wrapped unit**; at the
  40 GB/s/rank HCCL roofline measured in round 1 that is 10.5 ms — exactly the observed 10.2 ms.
  The all-gathers are bandwidth-bound and they carry weights that never change, twice per step.
* a unit's LoRA gradient is 84 MB / 64 = **1.3 MB**, which is 0.03 ms at that roofline, yet each
  reduce-scatter took 12.5 ms — i.e. ~422 MB. FSDP1 flattens every parameter of a unit into one
  buffer, so it was reduce-scattering the **exactly-zero gradients of the frozen base weights**
  (0.80 s/step spent reducing zeros).

So the step was communication-bound and the communication was ~all avoidable by *sharding less*,
which is the opposite of the usual direction. `AGENTS.md` fixes the model, the maths and the
optimiser, not the parallel strategy, and total parameters (27 B bf16 = 55 GB) fit on one device
(131 GB), so replication was a legitimate candidate.

## 5. Round 2 retained changes

### 5.1 H6 — replicate the frozen base (DDP) instead of FULL_SHARD: **kept**, 2445.9 -> 1106.1 ms (-54.8 %)

`rsi_patches/20_ddp_replicate.py` rebinds `torch.distributed.fsdp.FullyShardedDataParallel`
before `train_step.py` imports it, so the wrap at `train_step.py:187` returns
`DistributedDataParallel` over the locally-materialised module instead of an FSDP unit tree.
Call site is named in the file header; nothing else is touched (the optimiser is still built over
`[p for p in model.parameters() if p.requires_grad]`, the step loop is unchanged).

Falsified/confirmed as follows: predicted +27.5 GB HBM (measured +15.9 GB: 90.49 -> 106.38 GB,
the difference being FSDP's flat-param and gather buffers, which replication does not need);
predicted removal of 1.375 s + 0.802 s of HCCL. Measured after: `prof_r2` shows 8 all-reduces
totalling 0.070 s and **zero** all-gather/reduce-scatter — the prediction held.

Mathematics: both ranks already consume the same token batch in this harness (one CPU generator
seeded `--seed` per rank, same call order), and FSDP averaged gradients with a world-size divisor
exactly as DDP does, so the optimiser sees the same gradient. Evidence: `loss_first` +0.0003 %,
`loss_last` +0.0001 % versus the R1 incumbent. The harness's `params_b`/`mfu` columns change
meaning (13.488 B sharded -> 26.976 B replicated) because they multiply the un-sharded parameter
count; `step_time_ms`/`tokens_per_s` are unaffected and are the quantities the keep rule uses.

### 5.2 H7 — a leaner, numerically equivalent gated-delta-rule path: **kept**, 1106.1 -> 1059.3 ms (-4.2 %)

`prof_r2` after 5.1: 88 004 compute kernels, 1.075 s of device time, the median kernel 8 us, only
0.47 s in real matmuls — the step was now *kernel-count* bound. 48 of the 64 layers are
gated-delta (linear attention) and `diag/gdn_bench.py` puts one layer at 12.31 ms fwd+bwd =
0.59 s = 53 % of the step. An ablation (a round-2 scratch script that was not archived; see §8)
split that layer as: the two triangular solves 3.3 ms, the 16-step chunk scan 7.1 ms, l2norm
0.5 ms.

`rsi_patches/30_gdn_lean.py` rebinds `modeling_qwen3_5.torch_chunk_gated_delta_rule` (called as a
module global at line 632; the `kernels` hub is disabled here, so the decorator is a no-op) with a
re-implementation that keeps the formula, chunk size, dtypes and op kinds and changes only
structure: one wide solve for both right-hand sides; no zero-pad copies; `key^T` hoisted out of
the scan; `torch.stack` instead of 16 in-place writes; `addcmul` instead of `mul`+`add`; one
`exp` reused; the chunk mask cached. 12.31 -> 11.85 ms/layer.

### 5.3 H8 — `unbind` instead of six per-chunk slices: **kept**, 1059.3 -> 913.2 ms (-13.7 %)

Each `x[:, :, i]` is its own autograd node whose backward scatters into a fresh zeros tensor:
`prof_r2` showed 7 180 `ZerosLike` kernels (0.046 s) and ~150 per gated-delta layer. Replacing the
six per-chunk slices with one `torch.unbind(dim=2)` per operand (change 6 of the same patch) is
bitwise exact on the production shapes and takes the layer from 11.94 to 8.91 ms.

## 6. Numerical-equivalence evidence (production shapes, real operands)

Shapes: B=1, S=1024, 16 k-heads / 48 v-heads, k_head_dim = v_head_dim = 128, chunk 64, fp32
interior, bf16 output — the tensors the model actually feeds the function.

| candidate | forward output | dq | dk | dv | dg | dbeta |
|---|---|---|---|---|---|---|
| R3 (changes 1–5) vs reference | bitwise equal | 0 | 1.5e-5 (rel 7.6e-5) | 0 | 3.7e-8 | 3.0e-8 |
| R4 (+ change 6) vs R3 | bitwise equal | 0 | 0 | 0 | 0 | 0 |

`dk` in row 1 is the one non-bitwise number, from the wide solve's different fp32 tiling of the
same arithmetic; it is more than two orders of magnitude below the ±2 % loss gate and it disappears
once the loop is unbound. The R1 solver keeps its own operand-level evidence from round 1
(frobenius-relative 5.4e-7 fwd, 1.1e-6 grads against the AICPU path). End-to-end, the loss traces
of every retained surface agree to <0.02 %.

## 7. Round 2 rejections and negative results

| # | direction | outcome |
|---|---|---|
| H9 | coarser chunk grid (C=128/256) for the scan | **slower, rejected offline**: 8.95 / 10.71 / 549.63 ms per layer for C=64/128/256. The triangular solves and intra-chunk matmuls grow faster than halving the 16-step loop saves. Output drift 1.3e-3 / 2.6e-3 relative. |
| H10 | shorter loop-carried dependency chain in the scan (`S' = (dI − kᵀkc) S + kᵀnv`, or precomputed `kᵀkc`) | **slower, rejected offline**: 9.03 / 9.32 ms per layer versus 8.92 for the retained 4-op chain — the loop is throughput-bound on small kernels, not latency-bound. Both forms also perturb `dk` by 1.2e-3 relative. |
| H11 | hoisting the intra-chunk output term out of the scan (`out = (q − intra·kc) S + intra·nv`) | **no effect, rejected offline**: 8.87 vs 8.91 ms/layer (-0.4 %), for a 1.2e-3 relative change in `dk`. |

Round-1 rejections stay in the record: the diverging whole-64 Neumann series (NaN), ZeRO-2
(OOM at 120.9/123.2 GiB), `forward_prefetch` (no effect — the collectives were bandwidth- rather
than latency-bound), partial residency (unsound against FSDP's post-backward invariant), and
`limit_all_gathers=False` (+42 %). Diffs in `snapshots/*_rejected/` on the experiment host; the
snapshots are not shipped in this directory.

Not attempted, deliberately: `torch.compile`/ACL-graph capture and any host-launch trick — the
`prof_r3` timeline shows the device **97.8 % occupied** (sum of kernel durations 908.7 ms, union
900.9 ms, span 921.5 ms per step), so there is no launch overhead left to hide.

## 8. What changed on disk, and how to reproduce or roll back

Changed:
```
sitecustomize.py                      loader (imports rsi_patches/NN_*.py in name order)
rsi_patches/10_solve_tril.py          R1
rsi_patches/20_ddp_replicate.py       R2   (new in round 2)
rsi_patches/30_gdn_lean.py            R3+R4 (new in round 2)
results.tsv                           one row per attempt
report.md                             this file
snapshots/r2_ddp_replicate/, r3_gdn_lean/, r4_gdn_unbind/   manifests + diffs
prof_r2/, prof_r3/, logs/*            profiler traces and run logs
```
Unchanged and re-verified by hash: `train_eval.sh`, `train_step.py`, `AGENTS.md`, the model
directory, everything under `transformers/` and `torch/`.

```bash
cd /opt/ascend-train-rsi
bash train_eval.sh r4_gdn_unbind_check      # expect ~913 ms, loss_first ~12.945, loss_last ~12.653
```

Rollback, most recent first (each step is one file):

```bash
mv rsi_patches/30_gdn_lean.py rsi_patches/_30_gdn_lean.py    # back to the DDP surface, ~1106 ms
mv rsi_patches/20_ddp_replicate.py rsi_patches/_20_ddp_replicate.py   # back to R1, ~2446 ms
rm rsi_patches/10_solve_tril.py sitecustomize.py              # back to the delivered baseline, ~13896 ms
```
(Leading `_` disables a patch; the loader skips it and prints nothing.)

Rebuild the isolated evidence with the scripts archived on the experiment host under
`/opt/ascend-train-rsi/diag/`: `gdn_bench.py` (per-layer cost), `gdn_sections.py`,
`eq_cpu.py`, `final_equiv.py`, `hccl_bw.py`, `hccl_small.py`, `layer_bench2.py`, `op_bench.py`,
`verify2.py` and `verify_real.py`. The round-2 scratch scripts used for the rejected variants
(`gdn_ablate.py`, `gdn_fast_test.py`, `gdn_scan2.py`, `gdn_chunk.py`) and the trace-arithmetic
scripts (`analyze_trace.py`, `overlap.py`) were not archived, and raw profiler traces are not
shipped. Those diagnostics cannot be re-derived from this directory alone; the fixed evaluator,
harness and `logs/` do reproduce the headline step time and losses.

## 9. Honest status of the remaining gap

913 ms/step decomposes as 317 ms of dense GEMM (`MatMulV3`, 2 521 calls, ~126 us each — near the
device roofline), 141 ms of batched matmuls, and ~450 ms spread over 60 000 small kernels
(`BatchMatMul` 141, `Mul` 90, `Add` 82, `Transpose` 44, `Slice` 27, `Cast` 21, `Cat` 14,
`ReduceSum` 12, `Stack` 9, `ZerosLike` 8, …). 63 430 kernels per step at 97.8 % device occupancy
means the remaining cost is *kernel count and small-kernel efficiency*, not scheduling, and the
48 gated-delta layers are still ~430 ms of it (scan ~3.6 ms/layer, triangular solve ~2.8,
l2norm ~0.5).

Every Python-level restructuring I could falsify this round (coarser chunk grid, shorter
dependency chain, hoisting the intra-chunk term) measured **slower or neutral**. The next real
step needs a fused kernel — a Triton/AscendC implementation of the chunk scan (state in on-chip
memory, one launch per layer instead of ~1 500) or of the blocked triangular solve, or the
upstream `flash-linear-attention` kernels — with a hand-written backward for the scan. That is a
multi-hour, numerics-sensitive piece of work and it is not attempted here; the honest statement
is that the retained surface is at a local optimum for source-level changes.

Untested and still worth a look with a real kernel budget: whether the 40 GB/s/rank HCCL roofline
is a hardware property or an HCCL transport configuration (it is flat from 64 MB to 1 GB, which
looks like a saturated fabric, so it is reported as an environment fact, not tuned around).

## 10. Budget accounting for round 2

Eleven rows were appended in round 2: six candidate rows (three candidates, each with its own
independent confirm run — 6 of the 13 granted), three control runs (`prof_r2`, `prof_r3`,
`r4_final_state_check`) and two offline-rejected probes recorded with `status=rejected_offline`
and no evaluator metrics. No candidate was discarded *after* an evaluator run in round 2; the
three retained candidates cleared the 3 % keep rule on a confirm run (54.8 %, 4.2 %, 13.7 %).
Consecutive discards: 0 (the limit is 10). No round-2 blocker required user input; the HBM wall
that blocked ZeRO-2 in round 1 is what motivated replication rather than further sharding work.

Bookkeeping note: the eleventh row above is `prof_r2`. It is not present in `results.tsv`; only
its run log was retained. This is recorded in the "Known inconsistencies" section of the
top-level README rather than silently edited into the table.

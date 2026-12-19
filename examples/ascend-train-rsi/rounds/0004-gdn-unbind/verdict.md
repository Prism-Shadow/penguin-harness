# Round 0004 verdict — R4 retained, H9/H10 rejected offline

`30_gdn_lean.py` change 6 takes the step from **1,059.256 ms to 913.177 ms**
(**-13.8%** against the R3 keep run; **-13.7%** against the R3 confirm run at
1,057.794 ms), confirmed at 913.937 ms. The isolated layer moves from 11.94 to
8.91 ms (-25.4%). Forward and all gradients (`dq`, `dk`, `dv`, `dg`, `dbeta`) are
bitwise equal to R3 on production shapes.

Loss drift against the R3 incumbent is within 0.05% (`loss_first`) and 0.01%
(`loss_last`); no NaN/Inf. Peak HBM is 106.66 GB (confirm 106.51 GB).

`prof_r3` (8 steps under the profiler) shows 63,430 compute kernels, 904.0 ms of
compute, 4.7 ms of HCCL and 97.8% device occupancy: the step is kernel-bound,
not launch- or comm-bound.

## Rejected offline

| # | Direction | Result |
| --- | --- | --- |
| H9 | Coarser chunk grid (64/128/256) | Per-layer fwd+bwd 8.95 / 10.71 / 549.63 ms. A coarser grid is slower; C=256 is pathological. Output drift 1.3e-3 / 2.6e-3 relative. |
| H10 | Shorter loop-carried dependency chain (`S' = (dI − kᵀkc)S + kᵀnv`, or precomputed `kᵀkc`) | 9.03 / 9.32 ms per layer vs 8.92 for the retained 4-op chain. Throughput-bound, not latency-bound; both perturb `dk` by 1.2e-3 relative. |

## Final state

`r4_final_state_check` runs the delivered surface after the report/results/
snapshot writes: **913.897 ms**, 106.51 GB, losses 12.947149 / 12.653434. This is
the delivered incumbent. Against the baseline it is **-93.4% step time** and
**15.2× tokens/s**, with loss drift 0.016% / 0.014% for the R4 keep run against
the baseline and no NaN/Inf.

At 97.8% device occupancy and a median kernel around 8 µs, further source-level
restructuring measured slower or neutral. A fused Triton/AscendC kernel with a
hand-written backward is the next real step and was not attempted.

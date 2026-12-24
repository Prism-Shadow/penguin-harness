# Round 0003 — leaner gated-delta-rule path (R3)

## Hypothesis

After R2 the step is compute-bound: `prof_r2` shows 88,004 compute kernels,
1.075 s of device time, a median kernel around 8 µs and only 0.47 s in real
matmuls. 48 of the 64 layers are gated-delta (linear attention); one layer costs
12.31 ms fwd+bwd, i.e. 0.59 s or 53% of the step. An ablation splits that layer
into the two triangular solves (3.3 ms), the 16-step chunk scan (7.1 ms) and
l2norm (0.5 ms). The cost is kernel count, not FLOPs, so a structurally leaner
but numerically equivalent implementation should help.

## Candidate change

`30_gdn_lean.py` rebinds `modeling_qwen3_5.torch_chunk_gated_delta_rule` at its
line-632 call site and keeps the formula, chunk size, dtypes and op kinds. It
changes only structure:

1. one wide solve for both right-hand sides instead of two;
2. no zero-pad copies when the sequence length already divides the chunk size;
3. `key^T` hoisted out of the scan;
4. `torch.stack` instead of 16 in-place slice writes, `addcmul` for the state
   update;
5. one `exp` reused and the chunk mask cached.

## Acceptance

Correctness gate plus ≥3% improvement, independently confirmed. The isolated
layer must be measured on production shapes, and the candidate must report its
numerical difference against the reference path.

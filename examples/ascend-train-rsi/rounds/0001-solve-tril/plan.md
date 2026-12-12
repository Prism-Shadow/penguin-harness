# Round 0001 — remove the AICPU triangular solve (R1)

## Hypothesis

`transformers/models/qwen3_5/modeling_qwen3_5.py:385` solves the gated-delta-rule
UT transform with `torch.linalg.solve_triangular(...)` on the AICPU: 192 calls
per step at ~63 ms each, about 12.2 s of a 13.9 s step, and it blocks the host.
Replacing the operator with block-16 forward substitution — whose 16×16 diagonal
systems use a finite Neumann series of batched matmuls — should remove the AICPU
fallback while keeping the same function and the same numerics.

## Candidate changes

1. `10_solve_tril.py`: guarded monkeypatch of
   `torch.linalg.solve_triangular` for the unit-lower-triangular fp32 case.
2. `sitecustomize.py`: loader for `rsi_patches/NN_*.py`.

A first formulation, a whole-64 Neumann series (`r1_series64_probe`), is expected
to diverge: the block is not nilpotent enough for the fp32 partial sums.

After R1, the round also tests four communication/sharding directions from the
R1 incumbent:

- H2 `FULL_SHARD` → `SHARD_GRAD_OP` (ZeRO-3 → ZeRO-2).
- H3 FSDP `forward_prefetch=True`.
- H4 partial residency of FSDP units.
- H5 `limit_all_gathers=False`.

## Acceptance

The correctness gate (±2% on both losses, no NaN/Inf) plus a ≥3% `step_time_ms`
improvement, reproduced by an independent confirm run. Rejected candidates must
be restored before the next attempt.

# Round 0004 — unbind the per-chunk slices (R4)

## Hypothesis

Each `x[:, :, i]` slice in the gated-delta-rule scan is its own autograd node
whose backward scatters its gradient into a fresh zeros tensor. `prof_r2` shows
7,180 `ZerosLike` kernels (0.046 s), about 150 per gated-delta layer. Replacing
the six per-chunk slices with one `torch.unbind(dim=2)` per operand should remove
those kernels and their backward traffic without changing any value.

## Candidate change

Change 6 of `30_gdn_lean.py`: one unbind per loop operand (`new_values`,
`k_cumdecay`, `query`, `intra_chunk_attn`, `key_t`, `chunk_decay`) instead of six
per-chunk slice reads.

## Acceptance

Correctness gate plus ≥3% improvement, independently confirmed. The isolated
layer must be measured, and the candidate must be bitwise equal to the R3
surface (forward and all gradients) on production shapes.

## Also probed offline

- H9: coarser chunk grid (64/128/256).
- H10: shorter loop-carried dependency chain in the scan.

These are rejected without an evaluator run because the isolated layer is slower
or neutral; their numbers are in `metrics.json` and `report.md`.

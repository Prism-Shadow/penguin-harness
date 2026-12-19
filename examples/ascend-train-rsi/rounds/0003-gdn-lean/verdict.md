# Round 0003 verdict — R3 retained

`30_gdn_lean.py` changes 1–5 take the step from **1,106.055 ms to 1,059.256 ms**
(**-4.2%**), confirmed at 1,057.794 ms. The gain clears the 3% keep rule on its
own. The isolated layer moves from 13.07 to 11.85 ms fwd+bwd on production
shapes.

Numerical equivalence against the reference path on production shapes: forward
output bitwise equal; `dq` 0, `dv` 0, `dk` max abs 1.5e-5 (relative 7.6e-5),
`dg` 3.7e-8, `dbeta` 3.0e-8. The only non-bitwise value is `dk`, from the wide
solve's different fp32 tiling of the same arithmetic; it is five orders of
magnitude below the ±2% loss gate. End-to-end losses are within 0.02% of the DDP
incumbent.

The next round adds change 6 to the same file.

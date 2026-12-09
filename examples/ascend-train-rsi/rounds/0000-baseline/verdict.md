# Round 0000 verdict — baseline established

The untouched harness measures **13,896.083 ms/step** at **147.4 tokens/s**,
76.32 GB peak HBM, `loss_first` 12.947208 and `loss_last` 12.655046.

The no-change replicate `base_r1` gives 13,901.554 ms (+0.04%) and losses within
0.01%, so the keep rule's 3% threshold is far outside the noise band.

`baseline_comm` is slower (15,457.513 ms) because the comm meter synchronises
every collective; its 11.99% stall share is an upper bound used only for
diagnosis. `baseline_prof` is the 3-step profiled control; its raw trace is not
in this repository.

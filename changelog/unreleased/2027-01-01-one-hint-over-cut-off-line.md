# One hint over a cut-off line

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2631](https://github.com/Prism-Shadow/penguin-harness/pull/2631)

[中文版](2027-01-01-one-hint-over-cut-off-line.zh.md)

Resting the pointer on a cut-off line whose hint comes from a `<Tooltip>` around it, such as a long command in the list of a conversation's background processes, opened two identical hints on top of each other. It opens one.

## Details

- The hint for cut-off text now stays out of everything inside an element marked `data-tooltip-owned`. It had looked for the mark only on the line itself and on the elements between the pointer and the line.

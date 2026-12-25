# The component kit's code and stylesheet are smaller

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `kit`

[中文版](2026-12-25-kit-smaller-again.zh.md)

The parts that move from the app's screens into the component kit fit into its size limits.

## Details

- The emoji picker's table keeps the rule for skin tones in place of every toned emoji: 17 KB instead of 147 KB. The picker shows the same emoji.
- The stylesheet writes the focus ring, and how popups and dialogs open and close, once for all components that share it.

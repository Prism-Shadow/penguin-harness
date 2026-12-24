# The sidebar folds smoothly over the Cost Center

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `observability`, `organization`

[中文版](2026-12-25-charts-after-the-fold.zh.md)

Folding the sidebar while the Cost Center was open made the App stop for a moment: with a month of usage, one frame took over a tenth of a second. The slide now runs through, and the charts grow and shrink with their cards.

## Details

- While the sidebar slides, a chart is stretched with its card and its words stay undistorted. Before, it kept its old width: cut off as the sidebar opened, with an empty strip beside it as the sidebar folded.
- No chart is drawn anew during the slide. That happens right after it, one chart after the other, the ones on screen first.
- A chart draws all bars of a series, and all points of a line, as one shape. Before, every bar and point was built by itself, again for each width.
- The company's finance page draws its trend with the same chart, so it gains too.
- The tooltip, the arrow keys, the legend and the axes work as before.

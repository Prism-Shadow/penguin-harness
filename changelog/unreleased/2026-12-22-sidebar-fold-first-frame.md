# The sidebar folds on the frame after the click

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`, `setting`, `organization`, `kit`

[中文版](2026-12-22-sidebar-fold-first-frame.zh.md)

Folding or opening the sidebar beside a long conversation now starts at once. Before, the click was answered only after the whole page had been styled and laid out again.

## Details

- The first frame shows the content card and the sidebar moving. The page takes its new width in the next one, once.
- Everything on the page goes to its new place in step with the card, and goes there once: text, buttons, a panel at the side or below, and a transcript read to its end.
- A box whose text wraps to more or fewer lines changes its height smoothly, so nothing above or below it jumps.
- Where cards take another number of columns, as in App Center or on the start page of a side panel, no card crosses another on its way. The arrow keys pass over a card that is fading out.
- On a busy computer the page may get its turn late. It then moves over the usual time instead of jumping with the card.
- For kit users: `Sidebar` has `layout="expanded"`. Its content then stays laid out at the open width in both states, and folding does not render it again.

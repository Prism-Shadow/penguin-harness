# The edges you drag let go when they should, and the conversation stays at its end

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `kit`, `session`

[中文版](2026-12-22-resize-edges-let-go-and-keep-their-place.zh.md)

Dragging the sidebar's edge or the side panel's edge no longer leaves the conversation short of its last lines, and a drag now ends whenever the pointer is gone. Escape takes a drag back.

## Details

- A conversation read at its end stays at its end while an edge moves. Two widths in one frame could look like scrolling up, and the last lines went out of view by up to 600 px. Channels in company mode are corrected in the same frame too.
- The panel's edge can be dragged over its whole height, on the line itself too. An app docked in the panel used to cover it below the tabs.
- Only the edge being dragged lights up. A drag of the sidebar used to light the panels' edges too.
- The panel's edge can be taken beside the Trace page's toolbar as well.
- A press on the scrollbar beside the panel's edge scrolls, and a press on the edge drags. In a strip under 1 px wide it could do both.
- A drag goes on over a web page open in the panel. It used to stop at 478 px, where the page came under the pointer, and could stay on after the release.
- The Files panel's divider also goes on over a web page. It used to stay behind when the first move was a quick one.
- Dragging a divider with the mouse leaves the keyboard where it was, with the caret in place. The divider used to take it, and typing went nowhere afterwards.
- Escape during a drag returns the sidebar or the panel to the width it had. A web page that has the keyboard keeps the key for itself.
- A drag ends when the browser takes the pointer away, when the panel closes and when the sidebar folds. The width it reached is kept, and the panel opens with its animation again.
- The panel's edge stays where the pointer took it. It had jumped 3 to 4 px at the first move.
- An edge taken while its panel is still opening stays where it is. It used to jump to the full width and back.
- After a double click the arrow keys start from the width it went back to, and a screen reader hears the real width before the edge has the focus.

# App rows, App Center tiles and folders no longer repeat their title on hover

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `web`, `ui`, `workbench`, `organization`
- **PR:** [#2172](https://github.com/Prism-Shadow/penguin-harness/pull/2172)

[中文版](2026-12-11-tooltip-trim.zh.md)

Hovering an app's row in the sidebar's Apps list, or an App Center tile or folder, used to open a hint that repeated the visible title with its Agent, its state or the click's effect added ("Board, from Helper. Running; a click brings its window back"). Those rows and tiles now show no hint. Their accessible names still carry the Agent and the state for screen readers, and a title cut off by its column still shows in full on hover. A hint stays only where it tells the eye something new: a building tile says why it does not open, a failed tile says where its error is, and a tile or folder with a dot names what is waiting there. The collapsed rail and icon-only buttons keep their name hints. `AppRow` in the UI package no longer takes a `hint` prop.

The same rule removed four more hints that only repeated what was on screen: the "Ticket" and "View session" chips under a channel message (the "Reply to" chip still says where it jumps), an org-chart card's "Agent deleted" line, a composer reference chip for a top-level file or a short excerpt, and a top-level folder's row in the Files tree. Those still show their full text on hover when it is cut off.

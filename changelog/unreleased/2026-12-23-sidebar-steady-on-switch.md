# The sidebar stays when you switch to a conversation with its side panel open

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-23-sidebar-steady-on-switch.zh.md)

In a narrower window there is no room for the sidebar, the conversation and its side panel together. Clicking a conversation that had its panel open used to fold the sidebar under the pointer and slide the text across the page. Now the list stays where it is and the conversation opens with its panel closed. The panel button has a crossed-out eye to show that the panel is still open for this conversation, and pressing it brings the panel back.

## Details

- Panels that open by themselves, such as Agents while a subagent is working, no longer fold the sidebar either. They wait behind the same icon.
- Once the window is wide enough for both, the panel is there again.
- Dragging the window narrower and wider with a panel open folds the sidebar once and brings it back once. It used to fold and unfold twice on the way.
- If you unfold the sidebar beside an open panel, both are open again when you come back to that conversation.
- If the sidebar had folded to make room for a panel, it comes back together with the next page that has no panel. The list is still scrolled to where you left it, and nothing on the page moves.
- Coming back from Settings also leaves the list where it was.
- Reloading a conversation with its panel open still shows the panel.
- The fold button, and opening or closing the panel yourself, still move the sidebar smoothly.
- If you had folded the sidebar yourself, one press on the fold button brings it back beside an open panel. It took two.

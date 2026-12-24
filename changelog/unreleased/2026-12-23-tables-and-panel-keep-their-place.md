# Tables fit again in a wider window, and the "/" list leaves the bottom panel alone

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `kit`, `session`

[中文版](2026-12-23-tables-and-panel-keep-their-place.zh.md)

A table in an answer that was too wide for a narrow window kept its long lines when you made the window wide again, and ran out of the column until you reloaded the page. Now it wraps its cells as soon as that makes it fit.

## Details

- With the bottom panel open, the list that `/` opens used to squeeze the panel down to its tabs. The panel now stays where it is, and the list takes its room from the messages above.
- The shadow of the round shortcut button no longer ends in a straight line when the message box comes close to it. Where so little room is left that the button would touch the line above it, it is hidden until there is room again.
- The hint with a folder's whole path no longer covers the `+` and send buttons under a long message, and it keeps clear of the window's edges.
- After **Interrupt** on a queued message, the conversation goes on at its end. It used to stop above the new answer.

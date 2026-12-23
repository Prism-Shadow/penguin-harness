# The desktop window has no title band

- **Date:** 2026-12-21
- **Type:** feature
- **Scope:** `desktop`, `web`, `kit`

[中文版](2026-12-21-window-top-row.zh.md)

The 36 px band across the top of the desktop window, which held the traffic lights, the sidebar toggle, back and forward and the window's title, is gone. The window's top row is now the sidebar's top row beside the content pane's header: the toggle and back and forward sit after the traffic lights over the sidebar, and the content header drags the window. The window title is gone; the header already names the conversation.

## Details

- The toggle, back and forward stay in place when the sidebar folds to its rail; the content header then starts after them.
- On macOS the traffic lights are centred on the top row, which follows the theme pack's spacing, the text size and the page's zoom. They keep their own size and room at every zoom.
- On Windows and Linux, minimize, maximize and close sit at the right end of the top row.
- A page's own header (Agents, App Center, Models) drags the window too and moves clear of the controls when the sidebar is folded.
- A page that does not draw a top row of its own (an older Web App in attach mode) still gets the shell's fallback band.
- In a browser nothing changes.

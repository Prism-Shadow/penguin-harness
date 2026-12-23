# Dragging a panel's edge no longer lays out the whole document

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `ui`

[中文版](2026-12-23-long-documents-while-dragging.zh.md)

With a long Markdown file open in the Files panel, dragging the edge of the panel, the sidebar or the window only lays out the text near the view. The rest follows as soon as the edge rests.

## Details

- What is on screen wraps at every step of the drag, as before, and stays at the line being read.
- The selection, the marks of a search and the keyboard focus stay where they are. Selected text is always laid out, so a copy has all of it.
- The scroll bar shows the document's new length once the edge rests.

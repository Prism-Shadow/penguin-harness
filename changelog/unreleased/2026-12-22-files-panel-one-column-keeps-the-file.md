# The Files panel keeps the open file as it narrows to one column

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `workspace`, `ui`

[中文版](2026-12-22-files-panel-one-column-keeps-the-file.zh.md)

Dragging the side panel past the width where its two columns become one no longer rebuilds the open file. The file keeps its scroll position, the caret and anything typed but not saved, and the drag no longer stops for a moment there.

## Details

- The keyboard stays where it was: in the file being edited, in the document's find field, or in the message box. It had been taken from the message box each time the panel crossed that width.
- A find that is open in a document stays open with its words, and moves to its own line when there is one column.
- The file tree has the same width before and after a trip through one column.

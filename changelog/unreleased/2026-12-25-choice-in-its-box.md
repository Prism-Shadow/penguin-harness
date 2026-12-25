# A choice that needs two rows stays inside its box

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`, `agent`, `setting`, `storage`

[中文版](2026-12-25-choice-in-its-box.zh.md)

On a phone, the choice between "In a chat" and "Upload a zip" in the import dialogs let its second option slip out of the box and onto the text below. The box is now as high as its rows.

## Details

- Settings and Storage draw empty lists, the list of fonts and marked search results with the component kit's own parts. In the font dialog every place that matches the search is marked, not only the first.

# A dialog dims the whole kit page, the scroll bar's place included

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`, `workbench`

[中文版](2026-12-25-kit-page-veil.zh.md)

Where scroll bars are always shown, a dialog in a Workbench page made with `@prismshadow/penguin-kit` no longer leaves a bright strip at the right edge.

## Details

- The page under the dialog stays where it is while the dialog opens and closes.
- Printing with a picture open prints the picture alone. An open navigation menu and a floating panel are no longer on paper.

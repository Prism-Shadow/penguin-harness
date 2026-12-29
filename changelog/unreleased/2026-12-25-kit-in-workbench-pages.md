# Workbench pages can be built with the component kit

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `kit`, `workbench`, `web`, `ui`

[中文版](2026-12-25-kit-in-workbench-pages.zh.md)

A page an Agent writes in TSX can import `@prismshadow/penguin-kit`, the components the app itself is made of, with `lucide-react` for icons and `recharts` for charts. Pages that import `@prismshadow/penguin-ui` were left as they were.

## Details

- The kit's stylesheet, theme, language, tooltips and `toast()` are set up around such a page without code in it.
- Tailwind classes in the page's own files are compiled when the workbench loads.
- The page's props are checked against the kit's types on every load.
- A page loads only the parts of the kit and the icons it names.
- A page prints without messages, menus and scroll bars over its text; with a dialog open, the dialog alone is printed. A chart isn't cut in two at the edge of a sheet.

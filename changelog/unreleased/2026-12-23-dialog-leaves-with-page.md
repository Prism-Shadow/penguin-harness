# A dialog goes with the page you opened it on

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `ui`, `web`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2442](https://github.com/Prism-Shadow/penguin-harness/pull/2442)

[中文版](2026-12-23-dialog-leaves-with-page.zh.md)

If you pressed Back with a dialog open, the dialog stayed on top of the page you went to, and Escape did not close it. Now it leaves with its page, and it is there again when you return to that page. Menus, pickers, popovers and pictures shown large leave with their page too.

## Details

- `bodyPortal` in `@prismshadow/penguin-ui` draws an overlay in the document's body and hides it with its page. Every overlay of the package that a page opens uses it.

# The agent browser's scan gives element refs and reads the viewport

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `browser-automation`, `docs`
- **PR:** [#2111](https://github.com/Prism-Shadow/penguin-harness/pull/2111)

[中文版](2026-12-09-browser-refs.zh.md)

`penguin browser scan` marks every interactive element (links, buttons, fields, controls) and every landmark (navigation, forms, dialogs, menus, frames) with a short ref: `<button>[@12]Search</button>`, `[@13]<input name="q">`, and with `--text` `[@13] [INPUT …]`. `click @12`, `type @13 '<text>'`, `wait @12` / `wait --gone @12` and `scan --within @7` take a ref wherever they take a selector. The refs live in a WeakMap in the tab's isolated world; nothing is written into the page.

- A ref keeps naming its element across scans for as long as the element is on the page, however the page re-renders around it, including elements in open shadow roots and same-origin frames. Numbers only go up: the server gives each scan the highest ref issued so far, so a ref from a replaced element or an earlier document never names another element. Using a ref whose element is gone fails with 422 `ref_stale`, which says to scan again; `wait --gone` counts it as gone. The `ref_unsupported` error is gone.
- `scan` reads the viewport by default: subtrees wholly above or below it are left out, and a last line (`offscreen` in the JSON) counts the interactive elements there: `… 37 more interactive elements below the viewport, 4 above: scroll to them, or scan --full`. The viewport's lists are folded only when it is over its budget, 12,000 characters by default. `--full` reads the whole page as before (35,000 characters, long lists folded); `--within <@ref|selector>` reads one element's subtree whole (35,000 characters). The HTTP route takes `full` and `within`.
- A closed menu or dialog (a `dialog`, a `[popover]`, a `menu` / `listbox` / `dialog` role, or a dropdown-like class holding controls) is no longer dropped: it is kept as one element marked `hidden` whose text names it and its first items, at most 40 per scan, and it carries a ref so `wait @N` can wait for it to open. The scan also keeps the `aria-haspopup` attribute.
- The Skill tells the Agent to prefer refs to selectors, how to read the viewport line, `--within`, and closed menus; the CLI help, its Chinese messages and the CLI and Built-in Browser docs describe refs and the scan's scope.

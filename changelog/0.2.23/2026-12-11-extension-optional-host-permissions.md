# Chrome extension: installing it asks for no site access; a cookie import asks when you allow it

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `browser-extension`, `docs`
- **PR:** [#2175](https://github.com/Prism-Shadow/penguin-harness/pull/2175)

[中文版](2026-12-11-extension-optional-host-permissions.zh.md)

The PenguinHarness Browser extension no longer asks for access to every site when it is installed. The Chrome Web Store held updates that requested it for an in-depth review.

- The manifest's `cookies` permission and `*://*/*` host permission moved to `optional_permissions` and `optional_host_permissions`. Only the cookie import through the extension needs them; pairing, driving tabs and screenshots never did.
- On the import's consent page, **Allow** asks Chrome for both from that click. If Chrome asks and the user declines, the import is refused with `import_declined` and the page says Chrome gave no access. Chrome keeps a grant, so later imports ask on the consent page only.
- Without both, the extension refuses to read rather than hand over the few cookies Chrome would still show it.
- The docs' built-in browser page says when the extension asks for the two permissions.

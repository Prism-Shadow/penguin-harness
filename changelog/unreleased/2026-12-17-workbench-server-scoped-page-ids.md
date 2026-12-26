# Allocate server-scoped IDs for live workbench pages

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/scope`, `library/workbench`, `amsp`, `core`, `server`
- **PR:** [#2243](https://github.com/Prism-Shadow/penguin-harness/pull/2243)

[Chinese](2026-12-17-workbench-server-scoped-page-ids.zh.md)

Switched live workbench pages to dated, server-scoped `page-YYYY-MM-DD-<14-char Base58>` IDs durably reserved in `web.db` on boot.

## Details

- Omitted `pageId` and reservations on read-only queries for disabled or never-booted descriptors, and discarded bindings on failed initial boots.
- Retained `pageId` on live pages in-process across queries and reloads; disabling a workbench (via its own or the Agent-wide switch), uninstall, observed folder removal, Agent release, or server restart drops the binding so the next successful boot reserves a fresh ID.
- Forwarded optional `pageId` on `AppCenterShortcut` from in-memory live bindings without waking unopened workbenches, updated `AppTile` to distinguish a failed reload with a live Page still running from a failure with no live Page, and cleared `loaded` and `pageIds` before disposing trees during teardown and Agent release.
- Kept legacy Trace page sources readable and deprecated `formatPageId()` in `@prismshadow/penguin-core` (see [backward compatibility](2026-12-17-backward-compatibility.md)).

# A problem report is drawn with the new library

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `kit`, `web`, `web-plugin`

[中文版](2026-12-25-report-on-kit.zh.md)

The dialog behind "Report issue", and the action itself in a message or a notification, are now parts of `@prismshadow/penguin-kit`.

## Details

- What builds, masks and opens a report moved from `@prismshadow/penguin-ui` to `packages/web/src/lib/report`; a library takes it from `@prismshadow/penguin-web/internal`.
- The action keeps its red: `Link` has `tone="destructive"` for the way on from a failure.
- A plugin takes the types and `failureWords` from `@prismshadow/penguin-web-plugin`.
- "Report" in a plugin built against `@prismshadow/penguin-ui` opens the same dialog: the app takes over what such a plugin opens in the old library's store.

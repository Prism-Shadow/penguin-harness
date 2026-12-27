# Organize workbenches in Browser-First

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `library/workbench`, `examples/browser-first`

[中文版](2026-12-27-browser-first-workbench.zh.md)

The Host can now show a Workbench next to another Workbench's navigation. Browser-First uses this support and ships separately. Zip the `browser-first` folder under `examples`, import it into an Agent and open it in App Center.

## Details

- Opening a Workbench adds it to this Workspace or returns you to the one it already belongs to. Agent IDs distinguish apps from Agents with the same name.
- Switch tabs beside the open Workbench without leaving Browser-First. App Center remains available in the usual layout.
- Reloading restores the Workspace and selected app, even if its default tab changes. A reload can discard unsaved drafts.

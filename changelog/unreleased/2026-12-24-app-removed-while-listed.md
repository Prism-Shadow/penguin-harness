# An app removed while the App Center loads no longer shows as broken

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `library/workbench`

[中文版](2026-12-24-app-removed-while-listed.zh.md)

If you removed an app while the server was still loading the Agent's other apps, the App Center could show it once more, with an error about a missing file. The list now leaves it out.

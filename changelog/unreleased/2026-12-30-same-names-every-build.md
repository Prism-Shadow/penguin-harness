# Two builds of the same sources give the same files

- **Date:** 2026-12-30
- **Type:** process
- **Scope:** `scripts`, `packages`, `library`, `plugins`

[中文版](2026-12-30-same-names-every-build.zh.md)

Building core or a library twice from the same sources could give its shared chunks other names, because tsup lists a package's entries in any order. A plugin that bundles core then counted as changed: while the desktop app was packed, `backup` was built a second time, and the copy in the app differed from the one in the tree. Packages with several entries now name them (`scripts/named-entries.mjs`), and a test keeps a new one from giving tsup a list.

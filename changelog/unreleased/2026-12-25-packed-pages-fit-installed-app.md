# Slides opens at once after an install

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `server`, `desktop`

[中文版](2026-12-25-packed-pages-fit-installed-app.zh.md)

The desktop app brings its own apps ready to run, but those with pages written in TSX, such as Slides, were still compiled the first time they were opened after an install. They now open like the others. Packing the app also checks this in the finished app.

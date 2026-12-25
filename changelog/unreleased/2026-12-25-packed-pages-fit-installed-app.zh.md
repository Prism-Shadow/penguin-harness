# 安装后首次打开 Slides 不再等待编译

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `server`, `desktop`

[English](2026-12-25-packed-pages-fit-installed-app.md)

桌面应用自带的应用已预先编译，但页面用 TSX 编写的应用（例如 Slides）在安装后首次打开时仍会重新编译。现在它们与其他应用一样直接打开。打包时也会在成品应用中检查这一点。

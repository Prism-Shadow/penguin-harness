# 一排选项放得下时不再断成两行

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`

[English](2026-12-25-segmented-one-row.md)

在某些文字宽度下，`Segmented` 会把取整造成的一像素误差当成放不下，断成占满整页的两行。现在只要文字放得下，就始终保持一行。

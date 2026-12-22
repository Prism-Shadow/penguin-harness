# 用键盘收起目录树后，焦点仍留在文件面板里

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `workspace`

[English](2026-12-22-files-divider-keyboard.md)

在文件面板的分隔线上按 Home、Enter 或左方向键，可以收起目录树。收起后焦点会移到目录树按钮上，再按 Enter 就能重新展开。此前焦点会随分隔线一起丢失。

## 细节

- 分隔线仍会随目录树一起收起。

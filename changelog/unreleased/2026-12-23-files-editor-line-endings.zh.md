# 在文件面板里编辑文件时保留换行符

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#2465](https://github.com/Prism-Shadow/penguin-harness/pull/2465)

[English](2026-12-23-files-editor-line-endings.md)

在文件面板里编辑的文件，保存后仍是原来的换行符。

## 细节

- 只改动编辑过的行。以前在使用 Windows（CRLF）换行符的文件里改一处，整个文件的每一行都会变成 LF。
- 新增的行沿用文件第一行的换行符。混用两种换行符的文件，编辑范围以外保持原样。

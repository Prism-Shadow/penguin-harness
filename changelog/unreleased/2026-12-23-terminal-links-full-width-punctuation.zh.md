# 终端里紧挨中文标点的链接能打开正确地址

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `terminal`
- **PR:** [#2460](https://github.com/Prism-Shadow/penguin-harness/pull/2460)

[English](2026-12-23-terminal-links-full-width-punctuation.md)

终端里的链接到两侧的全角标点为止。

## 细节

- `服务已启动：http://localhost:5173/，按 Ctrl+C 退出` 这样的输出，点击后打开 `http://localhost:5173/`。以前逗号和后面的字也被算进地址。
- `http://localhost:5173，按 Ctrl+C 退出` 里的地址现在也能点。以前以端口结尾的地址后面紧跟这类标点时，根本不是链接。
- 地址里的中文和其他文字照常保留，例如 `https://a.co/wiki/中文`。

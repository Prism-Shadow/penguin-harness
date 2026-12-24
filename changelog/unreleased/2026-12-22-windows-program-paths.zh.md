# Windows 桌面版更新支持长路径

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2364](https://github.com/Prism-Shadow/penguin-harness/pull/2364)

[English](2026-12-22-windows-program-paths.md)

修复了 Windows 更新后仍停留在旧版本、程序已经退出却仍提示手动关闭的问题。即使随附文件的路径超出 Windows 传统长度限制，安装器也能在原目录更新文件清单未变的 0.2.21、0.2.22 和 0.2.23 版本。新版卸载器也能处理长路径，并保留程序清单之外的文件。

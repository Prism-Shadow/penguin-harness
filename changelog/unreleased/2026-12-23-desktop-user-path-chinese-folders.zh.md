# 添加 penguin 命令时保留用户 PATH 里的中文文件夹

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2458](https://github.com/Prism-Shadow/penguin-harness/pull/2458)

[English](2026-12-23-desktop-user-path-chinese-folders.md)

Windows 安装版把 `penguin` 命令加进用户 PATH 时，名字含中文或其他非 ASCII 字符的文件夹保持原样。

## 细节

- 按 UTF-8 从注册表读取 PATH。控制台使用 GBK 等其他代码页的系统上，`D:\软件\bin` 以前会被读成乱码，再原样写回。
- 只要 PATH 没有完整读出，就不改动它并报告失败。以前注册表查询没能运行，会被当成 PATH 为空。

# 面板回来时，终端保留最后几行输出

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `terminal`

[English](2026-12-24-terminal-keeps-last-lines.md)

右侧面板回来、侧栏同时让出位置时，面板里的终端可能会丢掉命令最后打印的一两行，也就是提示符上方的内容。现在这些内容会保留。

# 终端断线时输入的内容会保留

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/terminal`

[English](2026-12-29-terminal-typing-kept.md)

终端的连接断开时，输入的内容以前会丢失。现在会保留，恢复连接后按顺序发送，每个按键只发一次。断开超过一秒，面板上方会有提示。

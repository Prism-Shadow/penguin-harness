# Closing the window in full screen no longer leaves a black screen

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `desktop`
- **PR:** [#2358](https://github.com/Prism-Shadow/penguin-harness/pull/2358)

[中文版](2026-12-23-close-in-full-screen.zh.md)

On macOS, closing the desktop app's window while it is in full screen now takes it out of full screen first and then puts it away. Before, the window disappeared and left its full screen space behind, black and empty.

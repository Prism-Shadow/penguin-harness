# The server survives the reader of its output going away

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2437](https://github.com/Prism-Shadow/penguin-harness/pull/2437)

[中文版](2026-12-23-server-closed-output.zh.md)

When a pipe or terminal that reads the server's output closes, the server keeps answering requests and still stops when asked. It used to take a whole CPU core, answer nothing and ignore a normal stop.

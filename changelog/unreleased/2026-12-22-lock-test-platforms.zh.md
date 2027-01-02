# 服务器锁测试可在 macOS 和 Windows 上运行

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `server`
- **PR:** [#2384](https://github.com/Prism-Shadow/penguin-harness/pull/2384)

[English](2026-12-22-lock-test-platforms.md)

检查「一个数据根只允许一个服务器」的测试，在 macOS 上改用 `::1` 作为第二个回环地址，在 Windows 上不再要求被停止的服务器执行退出流程。

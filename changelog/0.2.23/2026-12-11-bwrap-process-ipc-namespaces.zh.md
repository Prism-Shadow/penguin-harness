# Linux 沙箱为每条命令隔离进程与 IPC 命名空间

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `sandbox-bwrap`
- **PR:** [#2224](https://github.com/Prism-Shadow/penguin-harness/pull/2224)

[English](2026-12-11-bwrap-process-ipc-namespaces.md)

bubblewrap 后端现在让每条受封禁的命令运行在各自的 PID 与 IPC 命名空间中（`--unshare-pid`、`--unshare-ipc`），`/proc` 按该 PID 命名空间挂载；加载时的自检也构建同一份基础配置。在受封禁的命令里执行 `ps`，只会列出这条命令自己的进程。

命令仍在 harness 的进程组内，因此停止命令仍会停止它启动的全部进程，宿主也照样能找到它监听的端口。命令留下的进程在其 shell 退出时随之结束。此前命令结束时 harness 本就会停止这些遗留进程；用 `setsid` 脱离进程组的进程，现在也会随之结束。

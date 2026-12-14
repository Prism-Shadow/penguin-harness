# The Linux sandbox gives each command its own process and IPC namespaces

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `sandbox-bwrap`
- **PR:** [#2224](https://github.com/Prism-Shadow/penguin-harness/pull/2224)

[中文版](2026-12-11-bwrap-process-ipc-namespaces.zh.md)

The bubblewrap backend now runs each confined command in its own PID and IPC namespaces (`--unshare-pid`, `--unshare-ipc`), with `/proc` mounted for that PID namespace. The load-time check builds the same base profile. `ps` inside a confined command lists only that command's own processes.

The command stays in the harness's process group, so stopping it still stops everything it started, and the host still finds the ports it listens on. Anything a command leaves running ends when the command's shell exits. The harness already stopped such leftovers when a command finished; a process that had left the group with `setsid` now ends with the rest.

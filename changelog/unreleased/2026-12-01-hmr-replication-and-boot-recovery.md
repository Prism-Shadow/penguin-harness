# Atomic HMR replication, socket ABI checks, and boot recovery

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `library/machine`, `server`, `web`
- **PR:** [#1995](https://github.com/Prism-Shadow/penguin-harness/pull/1995)

[中文版](2026-12-01-hmr-replication-and-boot-recovery.zh.md)

Remote HMR pushes now pack and validate only the active build's referenced store artifacts, stage them before swapping `harness.json`, and always repair the remote store during Reinstall.

## Details

- Rejected missing or out-of-store `platform.bundle`, `cli.bundle`, `web.manifest`, and `assets.dir` pointers before transferring an HMR archive.
- Required `apiSocketRef.sessionIsLive` during HMR host activation so incompatible hosts fail closed instead of looping WebSocket `1011` errors.
- Added local HTTP fallback on closed API sockets and bounded boot-read retries for projects and agents that re-verify the shell's user across `1008` session revocations.

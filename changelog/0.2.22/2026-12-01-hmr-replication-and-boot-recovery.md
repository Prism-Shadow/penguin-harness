# Atomic HMR replication, socket ABI checks, and boot recovery

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `library/machine`, `server`, `web`
- **PR:** [#1995](https://github.com/Prism-Shadow/penguin-harness/pull/1995)

[中文版](2026-12-01-hmr-replication-and-boot-recovery.zh.md)

Remote HMR pushes now pack only the active build's referenced store artifacts (excluding runtime `.unpacked/` caches), write the exact manifest bytes to a per-transfer staged filename that swaps into `harness.json` only after `tar` succeeds, and always re-replicate the store during Reinstall.

## Details

- Rejected missing or invalid `platform.bundle`, `cli.bundle`, `web.manifest`, and `assets.dir` pointers before transferring an HMR archive.
- Verified `apiSocketRef.sessionIsLive` when attaching API WebSockets and closed incompatible hosts with code `4026` so clients surface a host-upgrade error and stop reconnecting instead of misreporting `session_revoked` or looping `1011`.
- Added local HTTP fallback on closed API sockets and bounded boot-read retries for projects and agents that stop on auth, host-upgrade, or identity changes.

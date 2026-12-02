# Refuse secret stores across all file tools and resolve symlinks through `FsPort`

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2025](https://github.com/Prism-Shadow/penguin-harness/pull/2025)
- **Issue:** [#2014](https://github.com/Prism-Shadow/penguin-harness/issues/2014)

[中文版](2026-12-02-file-tools-secret-store-guard.zh.md)

`write_file` and `edit_file` previously accepted `.project_config.toml` and `.vault.toml` paths, overwriting or editing them and echoing existing plaintext credentials in unified diffs, while `read_file` resolved symlinks through host `node:fs/promises` `realpath` instead of the Session's `FsPort`. Centralized secret-store detection across `read_file`, `write_file`, and `edit_file` and routed all symlink and lock-key lookups through `FsPort`.

## Details

- Added `secret-store.ts` in `@prismshadow/penguin-core` and wired `read_file`, `write_file`, and `edit_file` to refuse `.project_config.toml`, `.vault.toml`, their in-place `atomicWriteFile` staging directories and files (`..vault.toml.tmp-*`, `..project_config.toml.tmp-*`), hard links (`nlink > 1`) sharing a store's `(dev, ino)` identity, and backing or `.tmp-*` staging paths of configured and `agent_state/.vault.toml` symlinked stores before statting, reading, diffing, creating directories, or writing; lexical matches return before touching a lazy confined `FsPort`.
- Expanded paths component-by-component in filesystem order through the injected `FsPort` (failing closed on indeterminate metadata errors during primary path and configured-store expansion and propagating `AbortSignal`), bound compaction writes to the resolved Session scratchpad at both the gate and writer, routed per-file lock-key lookups through `FsPort`, staged atomic writes exclusively (`wx`) inside owner-only `0o700` `.tmp-*` directories while streaming the confined worker program over `stdin` behind a compact `-e` bootstrap, and pinned destination parent directories across subdirectory creation, promotion, and staging cleanup.
- Extended secret-store matching to cover case variants, 40-hop and intermediate symlink chains, dangling symlinks targeting uncreated secret stores, and Windows drive/UNC/device prefixes, active-distro WSL UNC paths, trailing dots/spaces, and NTFS Alternate Data Stream suffixes without changing any tool's name, description, or parameter schema.

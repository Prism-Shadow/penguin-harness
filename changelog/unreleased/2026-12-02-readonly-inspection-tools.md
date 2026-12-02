# Built-in read-only workspace inspection tools (`list_files` and `search_files`)

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `server`, `library/session`, `web`, `cli`, `docs`
- **PR:** [#2024](https://github.com/Prism-Shadow/penguin-harness/pull/2024)
- **Issue:** [#1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961)

[中文版](2026-12-02-readonly-inspection-tools.zh.md)

Added two built-in read-only workspace inspection tools, `list_files` and `search_files` ([PRFC-0042](https://github.com/Prism-Shadow/penguin-harness/pull/1982)), with default `permission: "r"` so Sessions under `read-only` approval mode can list directories, match paths by glob, and search text across files without spawning a shell.

## Details

- Added `list_files` (`path`, `glob`, `depth`, `limit`) for bounded directory listing and path globbing with forward-slash relative output, trailing `/` on directories, linear-time DP glob evaluation (`*`, `?`, `[...]`, POSIX classes, `{a,b}`, `**`), deterministic sorting, and `.gitignore` / `.git/info/exclude` filtering that still permits direct `path` targeting of ignored directories.
- Added `search_files` (`pattern`, `path`, `glob`, `literal`, `limit`) for bounded regular-file regex and literal text search, with upfront static ReDoS checks plus a 50ms per-batch `node:vm` execution timeout, NUL-byte binary detection, chunked UTF-8 logical line assembly across 256 KiB boundaries, 1-based line numbers matching `read_file`, and 500-character match-centered display clipping.
- Enforced explicit partial-coverage footers whenever `limit`, inspected-entry, visited-directory, per-file byte, aggregate byte, unreadable-entry, or `maxOutputLength` caps stop scanning early, reserving bare `[no matches]`, `[no matching files]`, and `[empty directory]` strictly for exhaustive scans.
- Shared the inspection runtime across `localFsPort` and the confined sandbox helper (`fs-worker.ts`, bootstrapped over `stdin`), enforcing `O_NOFOLLOW | O_NONBLOCK` and `(dev, ino)` descriptor verification, canonical per-call inspection-root symlink containment, cooperative per-call cancellation (`__cancel`), and case-insensitive multi-hop `.vault.toml` and `.project_config.toml` guards across `read_file`, `list_files`, `search_files`, and missing-path hints.
- Stamped `ApprovalContext.toolPermission` from the executing `Session` so cross-Agent subagents evaluate `read-only` auto-approval against the child Agent's effective toolset while keeping AMSP wire records unchanged.
- Advanced `KERNEL_VERSION` to `2026-12-02` for opt-in Agent State smart-merge, and added tool aliases, target subtitles, approval payloads, and bilingual documentation across Web, Session, CLI, and Docs.

# CLI session discovery orders by recent activity, excludes internal sessions, and short-circuits exact session IDs

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `cli`, `server`
- **PR:** [#2026](https://github.com/Prism-Shadow/penguin-harness/pull/2026)
- **Issue:** [#2012](https://github.com/Prism-Shadow/penguin-harness/issues/2012)

[中文版](2026-12-02-cli-session-discovery-order.zh.md)

CLI latest-session selection (`penguin chat --resume`, bare `penguin session log` and `input`, and `penguin session rename`'s fallback when `PENGUIN_SESSION_ID` is unset) switched from creation order to recent-activity order with deterministic `sessionId` tie-breaking shared with `penguin session ls`, filtered out internal `subagent` and `company` sessions, and short-circuited exact `sessionId` matches during reference resolution.

## Details

- Updated `listAgentSessions` to request `order=activity`, exclude `subagent` and `company` sessions by default, and sort rows by parsed `lastActiveAt` instant descending — preserving sub-millisecond fractional digits — with `sessionId` descending breaking ties by Unicode code point (`compareSessionActivityDesc`), shared across `penguin session ls`, `penguin chat --resume`, bare `penguin session log` and `penguin session input`, and `penguin session rename`'s latest-session fallback.
- Preserved `cli` sessions created by `penguin run` in `penguin session ls -a` and automatic latest-session selection while keeping `subagent` and `company` sessions out of both default and `-a` listings, and skipped agents deleted mid-walk (`404 agent_not_found`) during project-wide `penguin session ls` and reference resolution.
- Updated `resolveSessionRef` to reject blank references up front, resolve `id/<payload>` strictly to the decoded exact `sessionId` and `frag/<payload>` as a shell-safe substring fragment within the selected host project, and return an exact `sessionId` match (such as imported `task-1` alongside `task-10`) before falling back to substring fragment matching across the project's sessions; `shortSessionId` shortens only standard session IDs, `[still running]` and `chat --resume` hints emit ASCII-encoded `id/<payload>` or `frag/<payload>` references when needed alongside validated `--project-id` / `--agent-id` / normalized `--server` flags, `session rename` and `session input` reject duplicate `-t` / `-m` flags, and `penguin session ls` formats leading-dash or whitespace-bearing IDs as `id/<payload>` and prints full session IDs on fragment collisions or `--agent-id` listings.

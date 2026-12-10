# CLI session discovery follows recent activity and leaves internal Sessions out

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `cli`, `library/agent`, `library/cli`, `docs`
- **PR:** [#2026](https://github.com/Prism-Shadow/penguin-harness/pull/2026)
- **Issue:** [#2012](https://github.com/Prism-Shadow/penguin-harness/issues/2012)

[中文版](2026-12-02-cli-session-discovery-order.zh.md)

The CLI picked and listed Sessions by recent activity rather than creation, stopped listing or picking `subagent` and `company` Sessions, and resolved an exact Session id before treating it as a fragment.

## Details

- `listAgentSessions` requested the server's `order=activity` listing and dropped `subagent` and `company` Sessions. Bare `penguin chat --resume`, `penguin session log`, `penguin session input` and the fallback of `penguin session rename` took the most recently active of the remaining Sessions; archived ones, such as those `penguin run` creates, stayed in.
- `penguin session ls` merged the agents' rows in the same activity order: `lastActiveAt` descending, ties broken by `sessionId` descending, both by code point.
- `resolveSessionRef` returned a Session whose id equals the argument before substring matching, so an imported `task-1` resolved beside `task-10`, and it refused a blank argument as not found.
- The CLI reference (`cli.en.md`, `cli.zh.md`) described the activity order, the excluded Sessions and the exact-id rule.
